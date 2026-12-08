// Where new sessions work, the one field for it (the session defaults' form, the start location picker): the machine
// ("A folder of its own on this device", or a machine the person may use at `workspace`) and, on a machine, its folder
// (a full path). Presentational: the caller keeps the values and says whether the folder is complete.

import { Dropdown, Field, Input, Stack } from "@earendil-works/elanor-react";
import type { MachineId, WorkspaceId } from "@earendil-works/p4/v1";
import { useMachines, useMessages } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

/** The machine value of a folder of its own on this device. */
export const OWN = "" as MachineId;

/** The field (see the file's head). */
export function LocationField({
	workspace,
	machine,
	folder,
	readOnly,
	onMachine,
	onFolder,
}: {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly folder: string;
	readonly readOnly: boolean;
	readonly onMachine: (machine: MachineId) => void;
	readonly onFolder: (folder: string) => void;
}) {
	const { t } = useMessages(messages);
	const machines = useMachines(workspace);
	// The machines the person may use here (the one chosen kept, so a saved choice still shows).
	const usable = (machines ?? []).filter((row) => row.usable || row.machine === machine);
	const items = [
		{ value: OWN, label: t("ownFolder") },
		...usable.map(({ machine, name }) => ({ value: machine, label: name })),
	];
	return (
		<Stack gap="small">
			<Dropdown.Root
				disabled={readOnly}
				items={items}
				// An item's value: a listed machine's id, or `OWN`.
				onValueChange={(next: string | null) => onMachine((next ?? OWN) as MachineId)}
				value={machine}
			>
				<Dropdown.Label>{t("location")}</Dropdown.Label>
				<Dropdown.Trigger data-sessions-location>
					<Dropdown.Value />
					<Dropdown.Icon />
				</Dropdown.Trigger>
				<Dropdown.Portal>
					<Dropdown.Positioner>
						<Dropdown.Popup>
							<Dropdown.List>
								{items.map((item) => (
									<Dropdown.Item data-sessions-location-item={item.value} key={item.value} value={item.value}>
										<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
									</Dropdown.Item>
								))}
							</Dropdown.List>
						</Dropdown.Popup>
					</Dropdown.Positioner>
				</Dropdown.Portal>
			</Dropdown.Root>
			{machine === OWN ? null : (
				<Field.Root>
					<Field.Label>{t("folder")}</Field.Label>
					<Input
						data-sessions-folder
						onChange={(event) => onFolder(event.currentTarget.value)}
						placeholder={t("folderPlaceholder")}
						readOnly={readOnly}
						value={folder}
					/>
					{folder.startsWith("/") ? null : <Field.Description>{t("fullPath")}</Field.Description>}
				</Field.Root>
			)}
		</Stack>
	);
}
