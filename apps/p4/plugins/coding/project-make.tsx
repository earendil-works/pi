// The project's make step (`ProjectMake`, ERNDL-1275; `MakeProps`): its folder (a full path, required), the model its
// sessions start with (prefilled from the nearest defaults; left untouched it is left out and the server copies it)
// and the machine (this device's unless the reader picks another they may use; the pick is kept as made, also when its
// row goes from the live list: it shows as no longer available and the make, checking the machine rule, refuses it,
// never a silent switch to this device), and Private (people from above never see it: one commit). The sheet's name
// field comes first and its Make submits; the sheet makes the project with the input.

import { Button, Dropdown, Field, Fieldset, Input, Stack } from "@earendil-works/elanor-react";
import type { FolderPath, MachineId, ModelChoice, WorkspaceId } from "@earendil-works/p4/v1";
import {
	type MakeProps,
	ModelPicker,
	PrivateChoice,
	useMachines,
	useMessages,
	useNewSessionModels,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useState } from "react";
import { useNearestDefaults } from "../sessions/nearest-defaults.ts";
import type { ProjectInput } from "./contract.ts";
import { messages } from "./messages.ts";

/** The machine choice's value for this device (no machine has this id): left out, the server takes this device. */
const THIS_DEVICE = "";

/** A machine the reader picked, as its row was when they picked it. */
type Picked = { readonly machine: MachineId; readonly name: string };

/** The make step (see the file's head). */
export function ProjectMake({ workspace, name, submit, blocked, onReady }: MakeProps<ProjectInput>) {
	return <ProjectForm before={name} blocked={blocked} onSubmit={onReady} submit={submit} workspace={workspace} />;
}

/**
 * The project's fields in `workspace` (`before`: the caller's own fields first), submitted as its make input once the
 * folder is a full path and the caller doesn't hold it back (`blocked`).
 */
export function ProjectForm({
	workspace,
	before,
	submit,
	blocked = false,
	onSubmit,
}: {
	readonly workspace: WorkspaceId;
	readonly before?: ReactNode;
	readonly submit: string;
	readonly blocked?: boolean;
	readonly onSubmit: (input: ProjectInput) => void;
}) {
	const { t } = useMessages(messages);
	const models = useNewSessionModels(workspace);
	const machines = useMachines(workspace);
	const { defaults } = useNearestDefaults(workspace);
	const [folder, setFolder] = useState("");
	const [model, setModel] = useState<ModelChoice | undefined>(undefined);
	// None: this device.
	const [picked, setPicked] = useState<Picked | undefined>(undefined);
	const [priv, setPrivate] = useState(false);
	const usable = (machines ?? []).filter((row) => row.usable);
	// The picked machine's row went (deleted, unlinked, Use withheld): it stays picked, shown as no longer available.
	const gone = picked !== undefined && !usable.some((row) => row.machine === picked.machine);
	const items = [
		{ value: THIS_DEVICE, label: t("thisDevice") },
		...usable.map((row) => ({ value: row.machine, label: row.name })),
		...(gone ? [{ value: picked.machine, label: t("machineGone", picked.name) }] : []),
	];
	const pick = (value: string | null) => {
		if (value === null || value === THIS_DEVICE) return setPicked(undefined);
		const row = usable.find((each) => each.machine === value);
		if (row !== undefined) setPicked({ machine: row.machine, name: row.name });
	};
	const ready = folder.startsWith("/") && !blocked;
	return (
		<form
			data-coding-project-make=""
			onSubmit={(event) => {
				event.preventDefault();
				if (!ready) return;
				onSubmit({
					// The person's text, a full path: `ProjectInput`'s schema checks it again at the make.
					folder: folder as FolderPath,
					...(model === undefined ? {} : { model }),
					...(picked === undefined ? {} : { machine: picked.machine }),
					...(priv ? { private: true } : {}),
				});
			}}
		>
			<Stack gap="small">
				{before}
				<Field.Root>
					<Field.Label>{t("folder")}</Field.Label>
					<Input
						data-coding-folder=""
						onChange={(event) => setFolder(event.currentTarget.value)}
						placeholder={t("folderPlaceholder")}
						value={folder}
					/>
					{folder.startsWith("/") ? null : <Field.Description>{t("fullPath")}</Field.Description>}
				</Field.Root>
				<Fieldset.Root>
					<Fieldset.Legend>{t("model")}</Fieldset.Legend>
					<ModelPicker models={models} onChange={setModel} value={model ?? defaults?.model ?? null} />
				</Fieldset.Root>
				<Dropdown.Root items={items} onValueChange={pick} value={picked?.machine ?? THIS_DEVICE}>
					<Dropdown.Label>{t("machine")}</Dropdown.Label>
					<Dropdown.Trigger data-coding-machine="" data-coding-machine-gone={gone ? "" : undefined}>
						<Dropdown.Value />
						<Dropdown.Icon />
					</Dropdown.Trigger>
					<Dropdown.Portal>
						<Dropdown.Positioner>
							<Dropdown.Popup>
								<Dropdown.List>
									{items.map((item) => (
										<Dropdown.Item data-coding-machine-item={item.value} key={item.value} value={item.value}>
											<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
										</Dropdown.Item>
									))}
								</Dropdown.List>
							</Dropdown.Popup>
						</Dropdown.Positioner>
					</Dropdown.Portal>
				</Dropdown.Root>
				<PrivateChoice checked={priv} onChange={setPrivate} />
				<Button data-coding-project-next="" disabled={!ready} type="submit">
					{submit}
				</Button>
			</Stack>
		</form>
	);
}
