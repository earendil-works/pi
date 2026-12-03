// The project's make step (`ProjectMake`, ERNDL-1275; `MakeProps`): its folder (a full path, required), the model its
// sessions start with (prefilled from the nearest defaults; left untouched it is left out and the server copies it)
// and the machine (this device's unless the reader picks another they may use). Next hands the input on; the generic
// make flow (or the app's New project sheet) makes the project with it.

import { Button, Dropdown, Field, Input, Stack } from "@earendil-works/elanor-react";
import type { ModelChoice } from "@earendil-works/p4/v1";
import { type MakeProps, ModelPicker, useMachines, useMessages, useNewSessionModels } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import type { ProjectInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { useNearestDefaults } from "./nearest-defaults.ts";

/** The machine choice's value for this device (no machine has this id): left out, the server takes this device. */
const THIS_DEVICE = "";

/** The make step (see the file's head). */
export function ProjectMake({ workspace, onReady }: MakeProps<ProjectInput>) {
	const { t } = useMessages(messages);
	const models = useNewSessionModels(workspace);
	const machines = useMachines(workspace);
	const { defaults } = useNearestDefaults(workspace);
	const [folder, setFolder] = useState("");
	const [model, setModel] = useState<ModelChoice | undefined>(undefined);
	const [machine, setMachine] = useState(THIS_DEVICE);
	const items = [
		{ value: THIS_DEVICE, label: t("thisDevice") },
		...(machines ?? []).filter((row) => row.usable).map((row) => ({ value: row.id, label: row.name })),
	];
	const complete = folder.startsWith("/");
	return (
		<form
			data-coding-project-make=""
			onSubmit={(event) => {
				event.preventDefault();
				if (!complete) return;
				onReady({
					folder,
					...(model === undefined ? {} : { model }),
					...(machine === THIS_DEVICE ? {} : { machine }),
				});
			}}
		>
			<Stack gap="small">
				<Field.Root>
					<Field.Label>{t("folder")}</Field.Label>
					<Input
						data-coding-folder=""
						onChange={(event) => setFolder(event.currentTarget.value)}
						placeholder={t("folderPlaceholder")}
						value={folder}
					/>
					{complete ? null : <Field.Description>{t("fullPath")}</Field.Description>}
				</Field.Root>
				<Field.Root>
					<Field.Label>{t("model")}</Field.Label>
					<ModelPicker models={models} onChange={setModel} value={model ?? defaults?.model ?? null} />
				</Field.Root>
				<Dropdown.Root
					items={items}
					onValueChange={(next: string | null) => setMachine(next ?? THIS_DEVICE)}
					value={machine}
				>
					<Dropdown.Label>{t("machine")}</Dropdown.Label>
					<Dropdown.Trigger data-coding-machine="">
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
				<Button data-coding-project-next="" disabled={!complete} type="submit">
					{t("next")}
				</Button>
			</Stack>
		</form>
	);
}
