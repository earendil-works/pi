// The backup thing's Settings part (target §5, §20 "Flat settings screens"): what the owner reads and sets about the
// Pi's backup, embeddable in any app's settings screen. One column on a phone and a desktop alike.
// Nothing without Manage: the part's reads are Manage's (its registration's `read`), so the page host draws a failed
// hold and leaves out a refused one.
// While backups are on, for Pi's owner, a note to keep the recovery key, with the secrets plugin's row showing it
// (`RecoveryKeyRow`). A field a lock from the config files fixes (`useLockedFields`) is read only, the lock's words
// below: the switch, or the target with its Radius and Clear rows; nothing either while what the files fix loads.
// Backups are coming soon: while off, the switch is read only and says so; one already on stays on and may be turned
// off.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { type FolderPath, idOf, thingsMessages, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { RadiusAccount } from "@earendil-works/pi-roam/v1/radius";
import {
	ActionRow,
	ErrorLine,
	LockIcon,
	RowHeading,
	RowList,
	RowNote,
	SheetFrame,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useComponent,
	useHeld,
	useLinks,
	useLockedFields,
	useMe,
	useMessages,
	useMessageText,
	useScreenId,
	useSheet,
	useTargetNames,
	useThing,
	useThings,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { RecoveryKeyRow } from "@earendil-works/pi-roam/v1/web/secrets";
import { LocationPicker } from "@earendil-works/pi-roam/v1/web/sessions";
import { memo, useRef, useState } from "react";
import styles from "./backup.module.css";
import {
	type BackupId,
	BackupKind,
	type BackupNow,
	type BackupState,
	type BackupTargetId,
	type ChosenTarget,
	type Counts,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { BackupsList, type SessionBackupRow, type StateKind } from "./own.ts";

/** The states, in the order the part lists them. */
const STATES: readonly StateKind[] = ["synced", "retrying", "paused", "stopped"];

/** Each state's label over its count of sessions and title of their sheet: its own key, as it agrees with sessions. */
const COUNT_LABELS = {
	synced: "sessionsSynced",
	retrying: "sessionsRetrying",
	paused: "sessionsPaused",
	stopped: "sessionsStopped",
} as const satisfies Record<StateKind, string>;

/** What the Settings part reads of the backup thing: Manage's overview. */
export const SETTINGS_READ = ["enabled", "target", "counts"] as const;

/** What the status line reads of the backup thing: how the server's own store stands. */
export const STATUS_READ = ["server"] as const;

/** The Settings part (see the file's head). */
export function BackupSettings({
	workspace,
	thing,
	held,
	readOnly,
}: ThingSettingsProps<typeof BackupKind, typeof SETTINGS_READ>) {
	const { enabled, target, counts } = held.data;
	const action = useAction(held);
	const { t } = useMessages(messages);
	const words = useMessages(thingsMessages);
	// The newest pick of where backups go: an older one's refusal (the store refuses a pick a newer one overtook) is no
	// one's to read.
	const latestPick = useRef(0);
	const manage = held.can.manage;
	const locks = useLockedFields(BackupKind.name, thing);
	// The reads are Manage's: a holder without it has no part (its hold is refused before it draws).
	if (manage === undefined) return null;
	const fixed = (field: string) => readOnly || locks === "loading" || locks?.fields.has(field) === true;
	const folder = folderOf(target);
	// A pick while the one before is out goes too (`overlap`); the latest wins: the store orders the saves, the part drops
	// an overtaken pick's answer.
	const choose = (location: Location) => {
		const pick = ++latestPick.current;
		return action.overlap(async (ctx) => {
			try {
				await manage.setTarget(
					{ type: "folder", settings: { machine: location.machine, path: location.folder } },
					ctx,
				);
			} catch (error) {
				if (pick !== latestPick.current) return;
				throw error;
			}
		});
	};
	return (
		<div className={styles.part} data-backup-settings="">
			<RowList>
				<SwitchRow
					checked={enabled}
					data={{ "data-backup-enabled": "" }}
					description={enabled ? undefined : t("enabledSoon")}
					disabled={action.pending}
					label={t("enabled")}
					onChange={
						fixed("enabled") || !enabled ? undefined : (on) => action.run((ctx) => manage.setEnabled(on, ctx))
					}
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
							onChange={fixed("target") ? undefined : choose}
							value={folder ?? null}
							workspace={workspace}
						/>
					}
					data={{ "data-backup-target": "" }}
					label={t("where")}
				/>
				{readOnly || (fixed("target") && target?.type !== "radius") ? null : (
					<RadiusTarget
						workspace={workspace}
						pending={action.pending}
						choose={
							fixed("target") || target?.type === "radius"
								? undefined
								: () => action.run((ctx) => manage.setTarget({ type: "radius", settings: {} }, ctx))
						}
					/>
				)}
				{fixed("target") || target === null ? null : (
					<ActionRow
						data={{ "data-backup-clear": "" }}
						disabled={action.pending}
						label={t("clear")}
						onChoose={() => action.run((ctx) => manage.setTarget(null, ctx))}
					/>
				)}
			</RowList>
			{locks === null || locks === "loading" ? null : (
				<RowNote data={{ "data-backup-locked": locks.by }} Icon={LockIcon}>
					{words.t("policyLocked", locks.by)}
				</RowNote>
			)}
			<ErrorLine text={action.error} />
			{fixed("target") ? null : <RowNote>{t("newPlace")}</RowNote>}
			{enabled && !readOnly ? <SaveRecoveryKey /> : null}
			{target === null ? null : (
				<Sessions backup={thing} counts={counts} target={target.target} workspace={workspace} />
			)}
		</div>
	);
}

/** Only the owner can sign the Pi in. A delegated manager can still choose a signed-in target. */
function RadiusTarget({
	workspace,
	pending,
	choose,
}: {
	readonly workspace: WorkspaceId;
	readonly pending: boolean;
	readonly choose: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const me = useMe();
	const links = useLinks();
	// Backup and Radius connection are both fixed in Global. Its listing respects the reader's grants.
	const listed = useThings(workspace, { kind: RadiusAccount });
	const row = listed.kind === "ready" ? listed.rows[0] : undefined;
	const account = useThing(RadiusAccount, workspace, row === undefined ? undefined : idOf(RadiusAccount, row), [
		"account",
	]);
	const owner = me?.kind === "person" && me.owner;
	const pick =
		choose === undefined ? null : (
			<ActionRow data={{ "data-backup-radius": "" }} disabled={pending} label={t("useRadius")} onChoose={choose} />
		);
	// Manage on Backup alone allows a target choice. Only a known sign-out should replace it with setup.
	if (row === undefined || account.kind !== "ready") {
		const lookup = row === undefined ? listed : account;
		if (pick === null || lookup.kind === "loading") return null;
		const error = lookup.kind === "failed" ? lookup.error : lookup.kind === "unavailable" ? lookup.why : undefined;
		return (
			<>
				{pick}
				<ErrorLine text={error} />
			</>
		);
	}
	if (account.held.data.account.status === "signedIn") return pick;
	return (
		<ValueRow
			data={{ "data-backup-radius-setup": "" }}
			label={t("radius")}
			description={t(owner ? "radiusSetup" : "radiusOwner")}
			href={owner ? links.href({ kind: "thing", workspace, thing: row.thing }, { kind: "settings" }) : undefined}
		/>
	);
}

/**
 * While backups are on, for Pi's owner: keep the recovery key (a backup never holds it, and restoring this Pi needs it
 * to bring the logins back), with the secrets plugin's row showing it. Nothing for anyone else: only the owner can read
 * the key.
 */
function SaveRecoveryKey() {
	const { t } = useMessages(messages);
	const Row = useComponent(RecoveryKeyRow);
	const me = useMe();
	if (me?.kind !== "person" || !me.owner) return null;
	return (
		<>
			<RowNote>
				<span data-backup-save-recovery-key="">{t("saveRecoveryKey")}</span>
			</RowNote>
			{Row === undefined ? null : (
				<RowList>
					<Row />
				</RowList>
			)}
		</>
	);
}

/**
 * How many sessions are in each state at the chosen target, each count opening its sessions in a sheet. The sheet is
 * this part's: it goes with the target (cleared, nothing is listed).
 */
function Sessions({ counts, ...place }: Place & { readonly counts: Counts }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const [state, setState] = useState<StateKind>("synced");
	return (
		<>
			<RowHeading>{t("sessions")}</RowHeading>
			<RowList>
				{STATES.map((each) => (
					<ValueRow
						data={{ "data-backup-state": each }}
						key={each}
						label={t(COUNT_LABELS[each])}
						onChoose={
							counts[each] === 0
								? undefined
								: () => {
										setState(each);
										sheet.open(SESSIONS);
									}
						}
						value={<span data-backup-count={each}>{t("stateCount", counts[each])}</span>}
					/>
				))}
			</RowList>
			{sheet.isOpen(SESSIONS) ? (
				<SheetFrame onClose={sheet.close} title={t(COUNT_LABELS[state])}>
					<SessionsIn {...place} state={state} />
				</SheetFrame>
			) : null}
		</>
	);
}

/** The status line under the backup's name: how this Pi's own data stands. */
export function BackupStatusLine({ held }: ThingSettingsProps<typeof BackupKind, typeof STATUS_READ>) {
	const { t } = useMessages(messages);
	const { server } = held.data;
	return <Text data-backup-server="">{server === null ? t("notYet") : <NowText now={server} />}</Text>;
}

/** The sheet of the sessions in one state. */
const SESSIONS = "sessions";

/** A folder target's place, as the part reads it from the chosen target (another type's: none). */
function folderOf(target: ChosenTarget | null): Location | undefined {
	if (target?.type !== "folder") return undefined;
	// machine-paths: stored as the folder target's open placed it (a placed folder), checked against its schema then.
	const { machine, path } = target.settings as { machine: MachineId; path: FolderPath };
	return { machine, folder: path };
}

/** Where the backup thing is, and the chosen target: the Settings part's workspace, thing and target. */
type Place = { readonly workspace: WorkspaceId; readonly backup: BackupId; readonly target: BackupTargetId };

/**
 * The sessions in `state` at target `target`, the longest in it first, a page at a time (`BackupsList`, one per
 * screen, target and state), named by one names hold per page of them (`useTargetNames` over the loaded rows'
 * sessions). Memoized, as its lines: the Settings part's changes (its counts, a call pending) don't draw the open sheet
 * again, and a change of one row, or of one session's name, draws that row's line alone (a list keeps an unchanged
 * row's object; a line takes its name as text).
 */
const SessionsIn = memo(function SessionsIn({
	state,
	workspace,
	backup,
	target,
}: Place & { readonly state: StateKind }) {
	const { t } = useMessages(messages);
	const screen = useScreenId();
	// The hold reads the list it shows: its first answer carries the rows.
	const hold = useHeld(BackupsList, { workspace, backup, screen, target, state }, LIST);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	// A new array each render is fine: the hook compares the ids one by one.
	const names = useTargetNames({ workspaces: held?.data.list.rows.map((row) => row.session) });
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (held === undefined) return null;
	const { list } = held.data;
	return (
		<Stack gap="xSmall">
			<ul className={styles.rows}>
				{list.rows.map((row) => (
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
			<ErrorLine text={action.error} />
		</Stack>
	);
});

/** What `SessionsIn` reads of its list: the rows. */
const LIST = ["list"] as const;

/**
 * One session in a state: its name (none: the generic label), why when it has a reason (and its details), and since
 * when.
 */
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
				<StateText state={row.state} subject="session" />
			</Text>
			{detailsOf(row.state) === "" ? null : (
				<Text className={styles.detail} data-backup-details="">
					{detailsOf(row.state)}
				</Text>
			)}
			<Text className={styles.detail}>{t("since", row.changedAt)}</Text>
		</li>
	);
});

/** Where a store stands now as text: `uploading`, or its state's. */
function NowText({ now }: { readonly now: BackupNow }) {
	const { t } = useMessages(messages);
	return now.kind === "uploading" ? t("uploading") : <StateText state={now} subject="pi" />;
}

/**
 * The keys of the state texts that agree with their subject, one session or this Pi (in French a session is feminine,
 * the Pi masculine).
 */
const SUBJECT_KEYS = {
	session: { synced: "sessionSynced", stoppedWhy: "sessionStoppedWhy" },
	pi: { synced: "piSynced", stoppedWhy: "piStoppedWhy" },
} as const;

/** A state's text: its kind, with its reason or problem (in the reader's language) where it has one. */
function StateText({ state, subject }: { readonly state: BackupState; readonly subject: keyof typeof SUBJECT_KEYS }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	switch (state.kind) {
		case "synced":
			return t(SUBJECT_KEYS[subject].synced);
		case "retrying":
			return t("retryingWhy", text(state.problem.message));
		case "paused":
			return t(state.reason === "off" ? "pausedOff" : "pausedNoTarget");
		case "stopped":
			return t(SUBJECT_KEYS[subject].stoppedWhy, text(state.problem.message));
	}
}

/** What the target, the network or the store said of a state's problem (`""`: nothing, or no problem). */
function detailsOf(state: BackupState): string {
	return state.kind === "retrying" || state.kind === "stopped" ? state.problem.details : "";
}
