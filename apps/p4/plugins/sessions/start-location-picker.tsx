// Where one new session works (`StartLocationPicker`, `/v1/web`; the coding app's start composer): its words as a
// button ("📁 /home/you/pi · This device", "📁 A new folder for each session · This device") opening the one location
// field (`location-field.tsx`, the session defaults' own) in a popover on a desktop, a sheet on a phone (Back closes
// it first); Use hands the location on, for this session's make only (the Defaults stay as they are).

import { Button, Popover, Stack } from "@earendil-works/elanor-react";
import type { FolderPath, Location, MachineId, WorkspaceId } from "@earendil-works/p4/v1";
import {
	FolderIcon,
	SheetFrame,
	useMachines,
	useMessages,
	useNarrowViewport,
	usePopup,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { LocationField, OWN } from "./location-field.tsx";
import { messages } from "./messages.ts";
import styles from "./start-location-picker.module.css";

/** What the picker takes: where, the location shown, and what a pick hands on. */
export type StartLocationPickerProps = {
	readonly workspace: WorkspaceId;
	/** `null`: a new folder for each session on this device. */
	readonly value: Location | null;
	readonly onChange: (location: Location | null) => void;
};

/** The picker (see the file's head). */
export function StartLocationPickerView({ workspace, value, onChange }: StartLocationPickerProps) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const popup = usePopup();
	const words = <LocationWords value={value} workspace={workspace} />;
	const pick = (next: Location | null) => {
		onChange(next);
		if (sheet.isOpen(SHEET)) sheet.close();
		popup.onOpenChange(false);
	};
	const trigger = (
		<Button
			className={styles.trigger}
			data-sessions-start-location=""
			density="compact"
			hierarchy="tertiary"
			iconStart={<FolderIcon />}
		>
			{words}
		</Button>
	);
	if (narrow || sheet.isOpen(SHEET))
		return (
			<>
				<Button
					className={styles.trigger}
					data-sessions-start-location=""
					density="compact"
					hierarchy="tertiary"
					iconStart={<FolderIcon />}
					onClick={() => sheet.open(SHEET)}
				>
					{words}
				</Button>
				{sheet.isOpen(SHEET) ? (
					<SheetFrame onClose={sheet.close} title={t("whereItWorks")}>
						<Choose onPick={pick} value={value} workspace={workspace} />
					</SheetFrame>
				) : null}
			</>
		);
	return (
		<Popover.Root {...popup}>
			<Popover.Trigger render={trigger} />
			<Popover.Portal>
				<Popover.Positioner align="start" side="top" sideOffset={4}>
					<Popover.Popup data-sessions-start-location-popup="">
						<Choose onPick={pick} value={value} workspace={workspace} />
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** The picker's sheet on a phone. */
const SHEET = "start-location";

/** The location field over `value`, and Use (held while a folder isn't a full path). */
function Choose({
	workspace,
	value,
	onPick,
}: {
	readonly workspace: WorkspaceId;
	readonly value: Location | null;
	readonly onPick: (location: Location | null) => void;
}) {
	const { t } = useMessages(messages);
	const [machine, setMachine] = useState<MachineId>(value?.machine ?? OWN);
	const [folder, setFolder] = useState(value?.folder ?? "");
	const complete = machine === OWN || folder.startsWith("/");
	return (
		<Stack data-sessions-start-location-choose="" gap="small">
			<LocationField
				folder={folder}
				machine={machine}
				onFolder={setFolder}
				onMachine={setMachine}
				readOnly={false}
				workspace={workspace}
			/>
			<div>
				<Button
					data-sessions-start-location-use=""
					disabled={!complete}
					onClick={() => onPick(machine === OWN ? null : { machine, folder: folder as FolderPath })}
				>
					{t("use")}
				</Button>
			</div>
		</Stack>
	);
}

/** Where a new session works, in plain words: its folder and machine, or a new folder for each on this device. */
export function LocationWords({
	value,
	workspace,
}: {
	readonly value: Location | null;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const machines = useMachines(workspace);
	if (value === null) return <>{t("newFolderEach")}</>;
	const machine = machines?.find((row) => row.machine === value.machine)?.name ?? value.machine;
	return <>{t("folderOn", value.folder, machine)}</>;
}
