// The folder picker's choices (`LocationChoices`, inside `LocationPicker`'s popover or sheet), one sheet in two states.
// Choosing: the machines the person may use where it is used (This device first, then the others by name; an offline
// one greyed and not offered), a tap only showing that machine's folders below; then on the chosen machine its home,
// the person's recent folders there (`RecentFolders`, up to five, newest first) and Browse…; a tap on a folder picks it.
// Browsing (Browse…): the files plugin's folder picker (`FolderPicker`, `/v1/web`) drawn inline here, on the chosen
// machine, opening at the folder shown (the value's on that machine, else the home), under a bar with Back and the
// machine's name; its "Use …" picks the folder it shows, placed by the machine first (`Files.folder`: a location stores
// the machine's spelling; a refusal shows under it; Back, a newer pick or the sheet's close drops an answer still out,
// a refusal of the machine (Use withdrawn) the picker's own words). Without the files plugin there is no Browse….
// Browsing is a state of the sheet, not a history step: its Back returns to the choosing state, the page's Back closes
// the sheet.
// Only a machine the person may use and that is online is the one whose folders show (the value's, else This device,
// else the first): one gone offline or out of reach is never picked from or named as another; with none, the sheet
// says so. Recent folders or a home that can't be read say so too.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { type FolderPath, type WorkspaceId, withAbortSignal } from "@earendil-works/p4/v1";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import { Files } from "@earendil-works/p4/v1/files";
import type { Location } from "@earendil-works/p4/v1/harness";
import {
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	ChoiceRow,
	ComputerIcon,
	ErrorLine,
	FolderOpenIcon,
	HistoryIcon,
	HomeIcon,
	RowHeading,
	RowList,
	useAction,
	useComponent,
	useHeld,
	useMessages,
	useThings,
} from "@earendil-works/p4/v1/web";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import { FolderPicker } from "@earendil-works/p4/v1/web/files";
import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./location-picker.module.css";
import { shortened, useHome } from "./location-words.tsx";
import { messages } from "./messages.ts";
import { RecentFolders } from "./own.ts";

/** A machine's row as `useMachines` answers it. */
type MachineRow = Extract<ReturnType<typeof useMachines>, { kind: "ready" }>["rows"][number];

/**
 * The choices (see the file's head): `onPick` gets the folder picked; `nullIsHome`, whether a `null` value is This
 * device's home (its Home row then the current one), not "nothing chosen yet" (a picker's `empty`).
 */
export function LocationChoices({
	workspace,
	value,
	nullIsHome,
	onPick,
}: {
	readonly workspace: WorkspaceId;
	readonly value: Location | null;
	readonly nullIsHome: boolean;
	readonly onPick: (location: Location) => void;
}) {
	const devices = useThings(workspace, { kind: ThisDevice });
	const device = devices.kind === "ready" ? (devices.rows[0]?.thing as MachineId | undefined) : undefined;
	const machinesHold = useMachines(workspace);
	const machines = machinesHold.kind === "ready" ? machinesHold.rows : undefined;
	const [chosen, setChosen] = useState<MachineId | undefined>(value?.machine);
	// Browsing a machine from a folder (`null`: its home); `undefined` while choosing.
	const [browsing, setBrowsing] = useState<{ readonly machine: MachineId; readonly start: FolderPath | null }>();
	// This device first (it is the machine of a `null` value), then the others the person may use, by name.
	const rows = useMemo(() => {
		const usable = (machines ?? []).filter((row) => row.usable);
		return [...usable.filter((row) => row.machine === device), ...usable.filter((row) => row.machine !== device)];
	}, [machines, device]);
	if (machines === undefined) return null;
	// Only a machine the person may use and that is online is ever the one whose folders show: the chosen one, else This
	// device, else the first that is (a machine gone offline or out of reach is never picked from, nor named otherwise).
	const pickable = (machine: MachineId | undefined) =>
		rows.find((row) => row.machine === machine && row.status !== "unavailable");
	const machine = pickable(chosen) ?? pickable(device) ?? rows.find((row) => row.status !== "unavailable");
	if (browsing !== undefined)
		return (
			<Browse
				machine={browsing.machine}
				onBack={() => setBrowsing(undefined)}
				onPick={(folder) => onPick({ machine: browsing.machine, folder })}
				row={pickable(browsing.machine)}
				start={browsing.start}
				workspace={workspace}
			/>
		);
	return (
		<Choose
			device={device}
			machine={machine}
			nullIsHome={nullIsHome}
			onBrowse={(start) => machine !== undefined && setBrowsing({ machine: machine.machine, start })}
			onMachine={setChosen}
			onPick={(folder) => machine !== undefined && onPick({ machine: machine.machine, folder })}
			rows={rows}
			value={value}
			workspace={workspace}
		/>
	);
}

/** What the choices read of the person's recent folders. */
const FOLDERS = ["folders"] as const;

/**
 * The choosing state: the machines the person may use, then the chosen one's home, recent folders and Browse…; with no
 * machine to pick (none usable and online), the machines alone and a line saying so.
 */
function Choose({
	workspace,
	rows,
	device,
	machine,
	value,
	nullIsHome,
	onMachine,
	onPick,
	onBrowse,
}: {
	readonly workspace: WorkspaceId;
	readonly rows: readonly MachineRow[];
	readonly device: MachineId | undefined;
	readonly machine: MachineRow | undefined;
	readonly value: Location | null;
	readonly nullIsHome: boolean;
	readonly onMachine: (machine: MachineId) => void;
	readonly onPick: (folder: FolderPath) => void;
	readonly onBrowse: (start: FolderPath | null) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<Stack className={styles.choices} data-sessions-location-choose="" gap="xxSmall">
			<RowHeading>{t("machineHeading")}</RowHeading>
			<RowList>
				{rows.map((row) => {
					const offline = row.status === "unavailable";
					const current = row.machine === machine?.machine;
					return (
						<ChoiceRow
							current={current}
							data={{ "data-sessions-location-machine": row.machine }}
							disabled={offline}
							end={offline ? t("machineOffline") : current ? <CheckIcon /> : undefined}
							Icon={ComputerIcon}
							key={row.machine}
							name={row.name}
							onChoose={() => onMachine(row.machine)}
						/>
					);
				})}
			</RowList>
			{machine === undefined ? (
				<Text data-sessions-location-none="">{t("noMachine")}</Text>
			) : (
				<Folders
					device={device}
					machine={machine}
					nullIsHome={nullIsHome}
					onBrowse={onBrowse}
					onPick={onPick}
					value={value}
					workspace={workspace}
				/>
			)}
		</Stack>
	);
}

/** The chosen machine's folders: its home, the person's recent folders there (or why they can't be read), Browse…. */
function Folders({
	workspace,
	device,
	machine,
	value,
	nullIsHome,
	onPick,
	onBrowse,
}: {
	readonly workspace: WorkspaceId;
	readonly device: MachineId | undefined;
	readonly machine: MachineRow;
	readonly value: Location | null;
	readonly nullIsHome: boolean;
	readonly onPick: (folder: FolderPath) => void;
	readonly onBrowse: (start: FolderPath | null) => void;
}) {
	const { t } = useMessages(messages);
	const home = useHome(workspace, machine.machine);
	const held = useHeld(RecentFolders, { machine: machine.machine }, FOLDERS);
	const recent = held.kind === "ready" ? held.held.data.folders : undefined;
	const homeFolder = home.kind === "known" ? home.home : undefined;
	const current = (folder: FolderPath) =>
		value === null
			? nullIsHome && machine.machine === device && folder === homeFolder
			: value.machine === machine.machine && value.folder === folder;
	const shownFolder = value !== null && value.machine === machine.machine ? value.folder : (homeFolder ?? null);
	// Browse… is the files plugin's folder picker: none without it.
	const browsable = useComponent(FolderPicker) !== undefined;
	return (
		<>
			<RowHeading>{t("folderOnMachine", machine.name)}</RowHeading>
			<RowList>
				<ChoiceRow
					current={homeFolder !== undefined && current(homeFolder)}
					data={{ "data-sessions-location-home": "" }}
					disabled={homeFolder === undefined}
					end={
						home.kind === "known" ? (
							<span className={styles.path}>{home.home}</span>
						) : home.kind === "failed" ? (
							(home.error ?? t("homeUnknown"))
						) : (
							t("connecting")
						)
					}
					Icon={HomeIcon}
					name={t("home")}
					onChoose={homeFolder === undefined ? undefined : () => onPick(homeFolder)}
				/>
				{(recent ?? [])
					.filter((folder) => folder !== homeFolder)
					.map((folder) => (
						<ChoiceRow
							current={current(folder)}
							data={{ "data-sessions-location-recent": folder }}
							end={current(folder) ? <CheckIcon /> : undefined}
							Icon={HistoryIcon}
							key={folder}
							name={shortened(folder, home)}
							onChoose={() => onPick(folder)}
						/>
					))}
				{browsable ? (
					<ChoiceRow
						data={{ "data-sessions-location-browse": "" }}
						end={<ChevronRightIcon />}
						Icon={FolderOpenIcon}
						name={t("browse")}
						onChoose={() => onBrowse(shownFolder)}
					/>
				) : null}
			</RowList>
			{/* The recent folders that can't be read say so, never shown as none. */}
			{held.kind === "failed" ? <ErrorLine text={held.error} /> : null}
		</>
	);
}

/** What the browsing state reads of `Files`: nothing, it only asks. */
const NO_READ = [] as const;

/**
 * The browsing state: the files plugin's folder picker on `machine`, inline, at `start` (see the file's head); once the
 * machine can't be used (offline, out of reach: `row` none), the line saying so with Back, never another machine's
 * name or folders.
 */
function Browse({
	workspace,
	machine,
	row,
	start,
	onBack,
	onPick,
}: {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly row: MachineRow | undefined;
	readonly start: FolderPath | null;
	readonly onBack: () => void;
	readonly onPick: (folder: FolderPath) => void;
}) {
	const { t } = useMessages(messages);
	const Picker = useComponent(FolderPicker);
	const hold = useHeld(Files, { workspace, machine }, NO_READ);
	const [error, setError] = useState<string>();
	// The placing under way (its cancel): a newer pick and the browsing's end (Back, the sheet's close) cancel it, so a
	// late answer picks nothing.
	const placing = useRef<() => void>(undefined);
	useEffect(() => () => placing.current?.(), []);
	const files = hold.kind === "ready" ? hold.held.plain : undefined;
	// A newer pick goes at once (`overlap`), the placing before it cancelled.
	const action = useAction(files);
	if (Picker === undefined) return null;
	// The picker hands back the folder it shows; the machine places it (the spelling a location stores).
	const pick = (held: NonNullable<typeof files>, path: string) => {
		placing.current?.();
		setError(undefined);
		const placed = new AbortController();
		placing.current = () => placed.abort();
		void action
			.overlap((ctx) => held.folder({ path }, withAbortSignal(placed.signal, ctx)))
			.then((folder) => {
				if (placed.signal.aborted) return;
				if (folder.kind === "done") onPick(folder.value);
				else setError(folder.error);
			});
	};
	return (
		<Stack align="stretch" className={styles.choices} data-sessions-location-browsing="" gap="xxSmall">
			<div className={styles.bar}>
				<Button
					data-sessions-location-back=""
					density="compact"
					hierarchy="tertiary"
					iconStart={<ChevronLeftIcon />}
					onClick={onBack}
				>
					{t("back")}
				</Button>
				<Text className={styles.barTitle}>{row?.name ?? t("machineGone")}</Text>
			</div>
			{row === undefined ? (
				<Text data-sessions-location-unusable="">{t("machineUnusable")}</Text>
			) : (
				<Picker
					frame="inline"
					machine={machine}
					onClose={onBack}
					// The picker shows a folder to use only while this same hold is ready; unavailable or failed (Use
					// withdrawn), it says why itself.
					onPick={(path) => files !== undefined && pick(files, path)}
					workspace={workspace}
					{...(start === null ? {} : { start })}
				/>
			)}
			<ErrorLine text={error} />
		</Stack>
	);
}
