// The folder picker's choices (`LocationChoices`, inside `LocationPicker`'s popover or sheet), one sheet in two states.
// Choosing: the machines the person may use where it is used (This device first, then the others by name; an offline
// one greyed and not offered), a tap only showing that machine's folders below; then on the chosen machine its home,
// the person's recent folders there (`RecentFolders`, up to five, newest first) and Browse…; a tap on a folder picks it.
// Browsing (Browse…): the files plugin's folder picker (`FolderPicker`, `/v1/web`) drawn inline here, on the chosen
// machine, opening at the folder shown (the value's on that machine, else the home), under a bar with Back and the
// machine's name; its "Use …" picks the folder it shows. Without the files plugin there is no Browse…. Browsing is a
// state of the sheet, not a history step: its Back returns to the choosing state, the page's Back closes the sheet.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { FolderPath, WorkspaceId } from "@earendil-works/p4/v1";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import type { Location } from "@earendil-works/p4/v1/harness";
import {
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	ChoiceList,
	ChoiceRow,
	ComputerIcon,
	FolderOpenIcon,
	HistoryIcon,
	HomeIcon,
	RowHeading,
	useComponent,
	useHeld,
	useMessages,
	useThings,
} from "@earendil-works/p4/v1/web";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import { FolderPicker } from "@earendil-works/p4/v1/web/files";
import { useState } from "react";
import styles from "./location-picker.module.css";
import { shortened, useHome } from "./location-words.tsx";
import { messages } from "./messages.ts";
import { RecentFolders } from "./own.ts";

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
	const [chosen, setChosen] = useState<MachineId | undefined>(value?.machine);
	const machine = chosen ?? device;
	// Browsing from a folder (`null`: the machine's home); `undefined` while choosing.
	const [browsing, setBrowsing] = useState<FolderPath | null | undefined>(undefined);
	if (machine === undefined) return null;
	if (browsing !== undefined)
		return (
			<Browse
				machine={machine}
				onBack={() => setBrowsing(undefined)}
				onPick={(folder) => onPick({ machine, folder })}
				start={browsing}
				workspace={workspace}
			/>
		);
	return (
		<Choose
			device={device}
			machine={machine}
			nullIsHome={nullIsHome}
			onBrowse={setBrowsing}
			onMachine={setChosen}
			onPick={(folder) => onPick({ machine, folder })}
			value={value}
			workspace={workspace}
		/>
	);
}

/** What the choices read of the person's recent folders. */
const FOLDERS = ["folders"] as const;

/** The choosing state: the machines, then the chosen one's home, recent folders and Browse…. */
function Choose({
	workspace,
	device,
	machine,
	value,
	nullIsHome,
	onMachine,
	onPick,
	onBrowse,
}: {
	readonly workspace: WorkspaceId;
	readonly device: MachineId | undefined;
	readonly machine: MachineId;
	readonly value: Location | null;
	readonly nullIsHome: boolean;
	readonly onMachine: (machine: MachineId) => void;
	readonly onPick: (folder: FolderPath) => void;
	readonly onBrowse: (start: FolderPath | null) => void;
}) {
	const { t } = useMessages(messages);
	const machines = useMachines(workspace);
	const home = useHome(workspace, machine);
	const held = useHeld(RecentFolders, { machine }, FOLDERS);
	const recent = held.kind === "ready" ? held.held.data.folders : undefined;
	// This device first (it is the machine of a `null` value), then the others the person may use, by name.
	const usable = (machines ?? []).filter((row) => row.usable);
	const rows = [...usable.filter((row) => row.machine === device), ...usable.filter((row) => row.machine !== device)];
	const current = (folder: FolderPath) =>
		value === null
			? nullIsHome && machine === device && folder === home
			: value.machine === machine && value.folder === folder;
	const name = rows.find((row) => row.machine === machine)?.name ?? t("thisDevice");
	const shownFolder = value !== null && value.machine === machine ? value.folder : home;
	// Browse… is the files plugin's folder picker: none without it.
	const browsable = useComponent(FolderPicker) !== undefined;
	return (
		<Stack className={styles.choices} data-sessions-location-choose="" gap="xxSmall">
			<RowHeading>{t("machineHeading")}</RowHeading>
			<ChoiceList>
				{rows.map((row) => {
					const offline = row.status === "unavailable";
					return (
						<ChoiceRow
							current={row.machine === machine}
							data={{ "data-sessions-location-machine": row.machine }}
							disabled={offline}
							end={offline ? t("machineOffline") : row.machine === machine ? <CheckIcon /> : undefined}
							Icon={ComputerIcon}
							key={row.machine}
							name={row.name}
							onChoose={() => onMachine(row.machine)}
						/>
					);
				})}
			</ChoiceList>
			<RowHeading>{t("folderOnMachine", name)}</RowHeading>
			<ChoiceList>
				<ChoiceRow
					current={home !== null && current(home)}
					data={{ "data-sessions-location-home": "" }}
					disabled={home === null}
					end={home === null ? t("connecting") : <span className={styles.path}>{home}</span>}
					Icon={HomeIcon}
					name={t("home")}
					onChoose={home === null ? undefined : () => onPick(home)}
				/>
				{(recent ?? [])
					.filter((folder) => folder !== home)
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
			</ChoiceList>
		</Stack>
	);
}

/** The browsing state: the files plugin's folder picker on `machine`, inline, at `start` (see the file's head). */
function Browse({
	workspace,
	machine,
	start,
	onBack,
	onPick,
}: {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly start: FolderPath | null;
	readonly onBack: () => void;
	readonly onPick: (folder: FolderPath) => void;
}) {
	const { t } = useMessages(messages);
	const machines = useMachines(workspace);
	const Picker = useComponent(FolderPicker);
	const name = machines?.find((row) => row.machine === machine)?.name ?? t("thisDevice");
	if (Picker === undefined) return null;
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
				<Text className={styles.barTitle}>{name}</Text>
			</div>
			<Picker
				frame="inline"
				machine={machine}
				onClose={onBack}
				// The picker hands back a resolved full path: a folder path.
				onPick={(path) => onPick(path as FolderPath)}
				workspace={workspace}
				{...(start === null ? {} : { start })}
			/>
		</Stack>
	);
}
