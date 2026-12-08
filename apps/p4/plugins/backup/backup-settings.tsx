// The backup thing's Settings part (target §5, §20 "Flat settings screens"): what the owner reads and sets about the
// Pi's backup, embeddable in any app's settings screen (`<ThingPart workspace={pi} thing={backup} part="Settings" />`).
// As rows: the switch "Back up this Pi"; where backups go, its sheet the target's form (a folder on one of the
// machines living in Pi, picked from those the owner may use there, and its full path; Save checks and opens it, a
// refusal saying why; Clear chooses nowhere); then Sessions, how many are in each state, each opening the sessions in
// it in a sheet (the longest in it first, a page at a time, named through their own holds). How the server's own store
// stands is the thing's status line (`BackupStatusLine`). One column on a phone and a desktop alike. Nothing without
// Manage.

import { Button, Dropdown, Field, Heading, Input, Stack, Text } from "@earendil-works/elanor-react";
import { type MachineId, type WorkspaceId, withTicks } from "@earendil-works/p4/v1";
import {
	RowHeading,
	RowList,
	SheetFrame,
	SwitchRow,
	type ThingViewProps,
	useAction,
	useHeld,
	useLive,
	useMachines,
	useMessages,
	useScreenId,
	useSheet,
	useWatch,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import styles from "./backup.module.css";
import {
	type BackupId,
	type BackupKind,
	type BackupState,
	type BackupStatus,
	BackupsList,
	type ChosenTarget,
	type SessionBackupRow,
	type StateKind,
} from "./contract.ts";
import { messages } from "./messages.ts";

/** The states, in the order the part lists them. */
const STATES: readonly StateKind[] = ["synced", "retrying", "paused", "stopped"];

/** The Settings part (see the file's head). */
export function BackupSettings({ workspace, thing, ref }: ThingViewProps<typeof BackupKind>) {
	const manage = withTicks(ref, "manage");
	const enabled = useWatch(manage?.enabled);
	const target = useWatch(manage?.target);
	const counts = useWatch(manage?.counts);
	const action = useAction();
	const sheet = useSheet();
	const [state, setState] = useState<StateKind>("synced");
	const { t } = useMessages(messages);
	if (manage === undefined || enabled === undefined || target === undefined || counts === undefined) return null;
	const folder = folderOf(target);
	return (
		<div className={styles.part} data-backup-settings="">
			<RowList>
				<SwitchRow
					checked={enabled}
					data={{ "data-backup-enabled": "" }}
					disabled={action.pending}
					label={t("enabled")}
					onChange={(on) => action.run((ctx) => manage.setEnabled(on, ctx))}
				/>
				<ValueRow
					data={{ "data-backup-target-open": "" }}
					label={t("where")}
					onChoose={() => sheet.open(TARGET)}
					value={
						target === null ? (
							t("noTarget")
						) : folder === undefined ? (
							target.type
						) : (
							<FolderWords folder={folder} workspace={workspace} />
						)
					}
				/>
			</RowList>
			{action.error === undefined ? null : (
				<Text className={styles.error} role="alert">
					{action.error}
				</Text>
			)}
			<RowHeading>{t("sessions")}</RowHeading>
			<RowList>
				{STATES.map((each) => (
					<ValueRow
						data={{ "data-backup-state": each }}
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
			{sheet.isOpen(TARGET) ? (
				<SheetFrame onClose={sheet.close} title={t("where")}>
					<TargetForm
						onClear={() => action.run((ctx) => manage.setTarget(null, ctx))}
						onSave={(machine, path) =>
							action.run(async (ctx) => {
								await manage.setTarget({ type: "folder", settings: { machine, path } }, ctx);
								sheet.close();
							})
						}
						pending={action.pending}
						target={target}
						workspace={workspace}
					/>
				</SheetFrame>
			) : null}
			{sheet.isOpen(SESSIONS) ? (
				<SheetFrame onClose={sheet.close} title={t(state)}>
					<SessionsIn backup={thing} state={state} workspace={workspace} />
				</SheetFrame>
			) : null}
		</div>
	);
}

/** The status line under the backup's name: how this Pi's own data stands. */
export function BackupStatusLine({ ref }: ThingViewProps<typeof BackupKind>) {
	const { t } = useMessages(messages);
	const server = useWatch(withTicks(ref, "manage")?.server);
	return <Text data-backup-server="">{server == null ? t("notYet") : <StatusText status={server} />}</Text>;
}

/** The sheets: where backups go, and the sessions in one state. */
const TARGET = "target";
const SESSIONS = "sessions";

/** A folder target in words: its path and its machine's name. */
function FolderWords({
	folder,
	workspace,
}: {
	readonly folder: { machine: MachineId; path: string };
	readonly workspace: WorkspaceId;
}) {
	const machines = useMachines(workspace);
	const name = machines?.find((row) => row.machine === folder.machine)?.name ?? "";
	return <>{name === "" ? folder.path : `${folder.path} · ${name}`}</>;
}

/** A folder target's settings, as the part reads them from the chosen target (another type's: none). */
function folderOf(target: ChosenTarget | null): { machine: MachineId; path: string } | undefined {
	if (target?.type !== "folder") return undefined;
	// The store checked them against the folder type's schema when they were chosen.
	return target.settings as { machine: MachineId; path: string };
}

/**
 * Where backups go: the machine (those the owner may use in `workspace`, the one chosen kept) and the folder's full
 * path, saved together; Clear while a target is chosen. A target of another type shows its type.
 */
function TargetForm({
	workspace,
	target,
	pending,
	onSave,
	onClear,
}: {
	readonly workspace: WorkspaceId;
	readonly target: ChosenTarget | null;
	readonly pending: boolean;
	readonly onSave: (machine: MachineId, path: string) => void;
	readonly onClear: () => void;
}) {
	const { t } = useMessages(messages);
	const machines = useMachines(workspace);
	const chosen = folderOf(target);
	// What the owner typed or picked; absent while untouched (the chosen target shows).
	const [machine, setMachine] = useState<MachineId | null>();
	const [path, setPath] = useState<string>();
	const shownMachine = machine === undefined ? (chosen?.machine ?? null) : machine;
	const shownPath = path ?? chosen?.path ?? "";
	const items = (machines ?? [])
		.filter((row) => row.usable || row.machine === shownMachine)
		.map(({ machine, name }) => ({ value: machine, label: name }));
	const complete = shownMachine !== null && shownPath.startsWith("/");
	return (
		<form
			data-backup-target=""
			onSubmit={(event) => {
				event.preventDefault();
				if (complete) onSave(shownMachine, shownPath);
			}}
		>
			<Stack gap="small">
				<Heading level={3} size={6}>
					{t("where")}
				</Heading>
				{target !== null && chosen === undefined ? <Text>{t("otherTarget", target.type)}</Text> : null}
				<Dropdown.Root
					items={items}
					onValueChange={(next: MachineId | null) => setMachine(next)}
					value={shownMachine}
				>
					<Dropdown.Label>{t("machine")}</Dropdown.Label>
					<Dropdown.Trigger data-backup-machine="">
						<Dropdown.Value placeholder={t("pickMachine")} />
						<Dropdown.Icon />
					</Dropdown.Trigger>
					<Dropdown.Portal>
						<Dropdown.Positioner>
							<Dropdown.Popup>
								<Dropdown.List>
									{items.map((item) => (
										<Dropdown.Item data-backup-machine-item={item.value} key={item.value} value={item.value}>
											<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
										</Dropdown.Item>
									))}
								</Dropdown.List>
							</Dropdown.Popup>
						</Dropdown.Positioner>
					</Dropdown.Portal>
				</Dropdown.Root>
				<Field.Root className={styles.field}>
					<Field.Label>{t("folderPath")}</Field.Label>
					<Input
						className={styles.path}
						data-backup-path=""
						onChange={(event) => setPath(event.currentTarget.value)}
						placeholder={t("folderPlaceholder")}
						value={shownPath}
					/>
					<Field.Description>{shownPath === "" || complete ? t("newPlace") : t("fullPath")}</Field.Description>
				</Field.Root>
				<Stack direction="row" gap="xSmall">
					<Button data-backup-save="" disabled={!complete || pending} type="submit">
						{t("save")}
					</Button>
					{target === null ? null : (
						<Button
							data-backup-clear=""
							disabled={pending}
							hierarchy="tertiary"
							onClick={() => {
								setMachine(undefined);
								setPath(undefined);
								onClear();
							}}
							type="button"
						>
							{t("clear")}
						</Button>
					)}
				</Stack>
			</Stack>
		</form>
	);
}

/** Where the backup thing is held: the Settings part's workspace and thing. */
type Held = { readonly workspace: WorkspaceId; readonly backup: BackupId };

/** The sessions in `state`, the longest in it first, a page at a time (`BackupsList`, one per screen and state). */
function SessionsIn({ state, workspace, backup }: Held & { readonly state: StateKind }) {
	const { t } = useMessages(messages);
	const screen = useScreenId();
	const held = useLive(
		// The hold names the list it shows: its first answer carries the rows.
		useHeld(BackupsList, { workspace, backup, screen, state }, { follow: ["list"] }),
	);
	const list = useWatch(held?.list);
	const action = useAction();
	if (held === undefined || list === undefined) return null;
	return (
		<Stack gap="xSmall">
			<ul className={styles.rows}>
				{list.rows.map((row) => (
					<SessionLine key={row.session} row={row} />
				))}
			</ul>
			{list.moreAfter ? (
				<Button
					data-backup-more={state}
					disabled={action.pending}
					hierarchy="tertiary"
					onClick={() => action.run((ctx) => held.more(ctx))}
				>
					{t("more")}
				</Button>
			) : null}
		</Stack>
	);
}

/** One session in a state: its name (through its own hold), why when it has a reason, and since when. */
function SessionLine({ row }: { readonly row: SessionBackupRow }) {
	const { t } = useMessages(messages);
	const held = useWorkspace(row.session);
	const name = useWatch(held.kind === "ready" ? held.ref.info : undefined)?.name;
	return (
		<li className={styles.row} data-backup-session={row.session}>
			<Text>{name ?? t("aSession")}</Text>
			<Text className={styles.detail}>
				<StateText state={row.state} />
			</Text>
			<Text className={styles.detail}>{t("since", row.changedAt)}</Text>
		</li>
	);
}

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
