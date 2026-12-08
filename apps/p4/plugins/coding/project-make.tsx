// The project's make form (`ProjectMake`, ERNDL-1275; `MakeProps`), as rows: its folder (a full path, required: the
// Folder row, its sheet the machine, This device's unless the reader picks another they may use, and the folder's
// path), the model its sessions start with (the model picker's rows, prefilled from the nearest defaults the person
// reads and sent as shown, never left to the server's nearest defaults, which may be ones the person can't read; the
// form waits until those are known), and Private (people from above never see it: one commit). This device's own row
// (the machines list names it as any machine; the server takes it when none is sent) is the This device choice, never
// a second entry beside it; a pick is kept as made, also when its row goes from the live list: it shows as no longer
// available and the make, checking the machine rule, refuses it, never a silent switch to this device. Until the
// folder is a full path the frame's Make is held, saying so. ERNDL-1598's folder picker replaces the Folder sheet.

import { Input } from "@earendil-works/elanor-react";
import { type FolderPath, type MachineId, type ModelChoice, ThisDevice } from "@earendil-works/p4/v1";
import {
	CheckIcon,
	ChoiceList,
	ChoiceRow,
	ComputerIcon,
	type MakeProps,
	ModelPicker,
	PrivateChoice,
	RowHeading,
	RowList,
	SheetFrame,
	useMachines,
	useMessages,
	useNearestDefaults,
	useNewSessionModels,
	useSheet,
	useThings,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useEffect, useState } from "react";
import type { ProjectInput } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./project-make.module.css";

/** A machine the reader picked, as its row was when they picked it. */
type Picked = { readonly machine: MachineId; readonly name: string };

/** The Folder row's sheet. */
const FOLDER_SHEET = "project-folder";

/** The make form (see the file's head). */
export function ProjectMake({ workspace, onState }: MakeProps<ProjectInput>) {
	const { t } = useMessages(messages);
	const models = useNewSessionModels(workspace);
	const machines = useMachines(workspace);
	const { defaults, known } = useNearestDefaults(workspace);
	const sheet = useSheet();
	const [folder, setFolder] = useState("");
	// Untouched, it shows the nearest readable defaults' model, and that is what is sent.
	const [model, setModel] = useState<ModelChoice | null | undefined>(undefined);
	const shownModel = model === undefined ? (defaults?.model ?? null) : model;
	// None: this device.
	const [picked, setPicked] = useState<Picked | undefined>(undefined);
	const [priv, setPrivate] = useState(false);
	// This device's own row (the machines list names it as any machine): it is the choice of none sent.
	const devices = useThings(workspace, { kind: ThisDevice });
	const device = devices.kind === "ready" ? devices.rows[0]?.thing : undefined;
	const usable = (machines ?? []).filter((row) => row.usable && row.machine !== device);
	// The picked machine's row went (deleted, moved out of reach, the person's rung below Use): it stays picked, shown
	// as no longer available.
	const gone = picked !== undefined && !usable.some((row) => row.machine === picked.machine);
	const machineName = picked === undefined ? t("thisDevice") : gone ? t("machineGone", picked.name) : picked.name;
	const full = folder.startsWith("/");
	useEffect(() =>
		onState(
			!known
				? { kind: "waiting" }
				: !full
					? { kind: "missing", line: folder === "" ? t("chooseFolder") : t("fullPath") }
					: {
							kind: "ready",
							input: {
								// The person's text, a full path: `ProjectInput`'s schema checks it again at the make.
								folder: folder as FolderPath,
								model: shownModel,
								...(picked === undefined ? {} : { machine: picked.machine }),
								...(priv ? { private: true } : {}),
							},
						},
		),
	);
	return (
		<div data-coding-project-make="">
			<RowList>
				<ValueRow
					data={{ "data-coding-folder-open": "" }}
					label={t("folder")}
					onChoose={() => sheet.open(FOLDER_SHEET)}
					value={full ? t("folderOnMachine", folder, machineName) : t("chooseFolderShort")}
				/>
				<ModelPicker models={models} onChange={setModel} value={shownModel} variant="rows" />
				<PrivateChoice checked={priv} onChange={setPrivate} />
			</RowList>
			{sheet.isOpen(FOLDER_SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("whereItWorks")}>
					<RowHeading>{t("machine")}</RowHeading>
					<ChoiceList>
						<ChoiceRow
							current={picked === undefined}
							data={{ "data-coding-machine-item": "" }}
							end={picked === undefined ? <CheckIcon /> : undefined}
							Icon={ComputerIcon}
							name={t("thisDevice")}
							onChoose={() => setPicked(undefined)}
						/>
						{usable.map((row) => (
							<ChoiceRow
								current={picked?.machine === row.machine}
								data={{ "data-coding-machine-item": row.machine }}
								end={picked?.machine === row.machine ? <CheckIcon /> : undefined}
								Icon={ComputerIcon}
								key={row.machine}
								name={row.name}
								onChoose={() => setPicked({ machine: row.machine, name: row.name })}
							/>
						))}
						{gone ? (
							<ChoiceRow
								current
								end={<CheckIcon />}
								Icon={ComputerIcon}
								name={t("machineGone", picked.name)}
								onChoose={() => undefined}
							/>
						) : null}
					</ChoiceList>
					<RowHeading>{t("folderOn", machineName)}</RowHeading>
					<div className={styles.path}>
						<Input
							aria-label={t("folder")}
							data-coding-folder=""
							onChange={(event) => setFolder(event.currentTarget.value)}
							onKeyDown={(event) => {
								if (event.key === "Enter" && full) sheet.close();
							}}
							placeholder={t("folderPlaceholder")}
							value={folder}
						/>
					</div>
				</SheetFrame>
			) : null}
		</div>
	);
}
