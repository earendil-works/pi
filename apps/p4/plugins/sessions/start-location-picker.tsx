// Where one new session works (`StartLocationPicker`, `/v1/web`; the coding app's start composer and the session
// defaults' Folder row): its words in the model picker's ghost look ("🖥 This device · ~/code/pi", "🖥 This device · a
// new folder for each session"), the machine first, truncating within its own width; a press opens the choices as rows,
// a tap applying and closing (no button): a new folder for each session on this device, and the location shown when it
// names one. In a popover on a desktop, a sheet on a phone (Back closes it first). ERNDL-1598's folder picker replaces
// the choices. A pick is handed on, for this session's make only (the Defaults stay as they are).

import { Button, Popover } from "@earendil-works/elanor-react";
import type { Location, WorkspaceId } from "@earendil-works/p4/v1";
import {
	CheckIcon,
	ChoiceList,
	ChoiceRow,
	ComputerIcon,
	KeyboardArrowDownIcon,
	SheetFrame,
	useMachines,
	useMessages,
	useNarrowViewport,
	usePopup,
	useSheet,
} from "@earendil-works/p4/v1/web";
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
			iconEnd={<KeyboardArrowDownIcon />}
			iconStart={<ComputerIcon />}
			onClick={narrow ? () => sheet.open(SHEET) : undefined}
		>
			<span className={styles.words}>
				<LocationWords value={value} workspace={workspace} />
			</span>
		</Button>
	);
	const choices = <Choose onPick={pick} value={value} workspace={workspace} />;
	if (narrow || sheet.isOpen(SHEET))
		return (
			<>
				{trigger}
				{sheet.isOpen(SHEET) ? (
					<SheetFrame onClose={sheet.close} title={t("whereItWorks")}>
						{choices}
					</SheetFrame>
				) : null}
			</>
		);
	return (
		<Popover.Root {...popup}>
			<Popover.Trigger render={trigger} />
			<Popover.Portal>
				<Popover.Positioner align="start" side="top" sideOffset={4}>
					<Popover.Popup className={styles.popup} data-sessions-start-location-popup="">
						{choices}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** The picker's sheet on a phone. */
const SHEET = "start-location";

/** The choices, as rows applying on a tap (see the file's head). */
function Choose({
	workspace,
	value,
	onPick,
}: {
	readonly workspace: WorkspaceId;
	readonly value: Location | null;
	readonly onPick: (location: Location | null) => void;
}) {
	return (
		<ChoiceList>
			<ChoiceRow
				current={value === null}
				data={{ "data-sessions-start-location-own": "" }}
				end={value === null ? <CheckIcon /> : undefined}
				Icon={ComputerIcon}
				name={<LocationWords value={null} workspace={workspace} />}
				onChoose={() => onPick(null)}
			/>
			{value === null ? null : (
				<ChoiceRow
					current
					data={{ "data-sessions-start-location-shown": "" }}
					end={<CheckIcon />}
					Icon={ComputerIcon}
					name={<LocationWords value={value} workspace={workspace} />}
					onChoose={() => onPick(value)}
				/>
			)}
		</ChoiceList>
	);
}

/** Where a new session works, in plain words: its machine and folder, or this device and a new folder for each. */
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
	return <>{t("folderOn", machine, value.folder)}</>;
}
