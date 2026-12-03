// The New project sheet (ERNDL-1277): a name and the project's make step (`ProjectMake`), then the project made in
// Coding through `Workspace.makeWorkspace` and opened inside the app while the sheet is open (its history entry taken:
// Back from the project lands where the person was). The rail expands the new project, being on the address's path.

import { Field, Input, Stack, Text } from "@earendil-works/elanor-react";
import { withTicks } from "@earendil-works/p4/v1";
import { navigate, SheetFrame, targetPath, useAction, useMessages, useWorkspace } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { useDialog } from "../things/dialog.ts";
import { APP } from "./app-id.ts";
import { Project } from "./contract.ts";
import { messages } from "./messages.ts";
import { ProjectMake } from "./project-make.tsx";

/** The sheet for a new project in Coding `coding` (`codingPath`: Pi down to it); `onClose` once it ended. */
export function NewProject({
	coding,
	codingPath,
	onClose,
}: {
	readonly coding: string;
	readonly codingPath: readonly string[];
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const { sheet, open } = useDialog(onClose);
	const held = useWorkspace(coding);
	const [name, setName] = useState("");
	const action = useAction();
	if (!open) return null;
	const maker = held.kind === "ready" ? withTicks(held.ref, "make") : undefined;
	return (
		<SheetFrame onClose={sheet.close} title={t("newProject")}>
			<Stack data-coding-new-project-sheet="" gap="small">
				<Field.Root>
					<Field.Label>{t("name")}</Field.Label>
					<Input
						data-coding-project-name=""
						onChange={(event) => setName(event.currentTarget.value)}
						value={name}
					/>
				</Field.Root>
				<ProjectMake
					onReady={(input) => {
						if (maker === undefined || name.trim() === "") return;
						action.run(async (ctx) => {
							const { workspace: project } = await maker.makeWorkspace({ kind: Project.name, name, input }, ctx);
							navigate(targetPath([...codingPath, project], { kind: "workspace", workspace: project }, APP));
						});
					}}
					workspace={coding}
				/>
				{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
			</Stack>
		</SheetFrame>
	);
}
