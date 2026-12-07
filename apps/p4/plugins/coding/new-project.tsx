// The New project sheet (ERNDL-1277): the project's name and its fields (`ProjectForm`), then the project made in
// Coding through `Workspace.makeWorkspace` and opened inside the app while the sheet is open (its history entry taken:
// Back from the project lands where the person was). Make is held until the name is given, Make there is offered and
// the folder is a full path, and while a make is out; one that finishes after the sheet closed moves nothing
// (`sheet-make.ts`). The rail expands the new project, being on the address's path.

import { Field, Input, Text } from "@earendil-works/elanor-react";
import { type WorkspaceId, withTicks } from "@earendil-works/p4/v1";
import { SheetFrame, targetPath, useMessages, useWorkspace } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { useDialog } from "../things/dialog.ts";
import { APP } from "./app-id.ts";
import { Project } from "./contract.ts";
import { messages } from "./messages.ts";
import { ProjectForm } from "./project-make.tsx";
import { useSheetMake } from "./sheet-make.ts";

/** The sheet for a new project in Coding `coding` (`codingPath`: Pi down to it); `onClose` once it ended. */
export function NewProject({
	coding,
	codingPath,
	onClose,
}: {
	readonly coding: WorkspaceId;
	readonly codingPath: readonly WorkspaceId[];
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const { sheet, open } = useDialog(onClose);
	const held = useWorkspace(coding);
	const [name, setName] = useState("");
	const making = useSheetMake(open);
	if (!open) return null;
	const maker = held.kind === "ready" ? withTicks(held.ref, "make") : undefined;
	const named = name.trim() !== "";
	return (
		<SheetFrame onClose={sheet.close} title={t("newProject")}>
			<div data-coding-new-project-sheet="">
				<ProjectForm
					before={
						<Field.Root>
							<Field.Label>{t("name")}</Field.Label>
							<Input
								data-coding-project-name=""
								onChange={(event) => setName(event.currentTarget.value)}
								value={name}
							/>
							{named ? null : <Field.Description>{t("nameNeeded")}</Field.Description>}
						</Field.Root>
					}
					blocked={!named || maker === undefined || making.pending}
					onSubmit={(input) =>
						making.run(async (ctx) => {
							// `blocked` holds the submit until the maker is there.
							const { workspace: project } = await maker!.makeWorkspace(
								{ kind: Project.name, name, input },
								ctx,
							);
							return targetPath([...codingPath, project], { kind: "workspace", workspace: project }, APP);
						})
					}
					submit={t("make")}
					workspace={coding}
				/>
				{making.error === undefined ? null : <Text role="alert">{making.error}</Text>}
			</div>
		</SheetFrame>
	);
}
