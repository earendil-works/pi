// The new-session sheet (ERNDL-1277): a name ("New session") and the model, prefilled from the nearest defaults (what
// the form leaves out the server fills the same way), with the first-login ask while no model reaches a new session
// there. Making the session navigates to it inside the app while the sheet is open, which takes the sheet's history
// entry (things-decisions 198): Back from the new session lands where the person was. One make at a time; one that
// finishes after the sheet closed (Back) moves nothing (`sheet-make.ts`).

import { Button, Field, Fieldset, Input, Stack, Text } from "@earendil-works/elanor-react";
import { type ModelChoice, SessionWorkspace, type WorkspaceId, withTicks } from "@earendil-works/p4/v1";
import {
	ModelPicker,
	SheetFrame,
	targetPath,
	useMessages,
	useNewSessionModels,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { useNearestDefaults } from "../sessions/nearest-defaults.ts";
import { useDialog } from "../things/dialog.ts";
import { APP } from "./app-id.ts";
import { FirstLogin } from "./first-login.tsx";
import { messages } from "./messages.ts";
import { useSheetMake } from "./sheet-make.ts";

/** The sheet for a new session in `level` (`levelPath`: Pi down to it); `onClose` once it ended. */
export function NewSession({
	level,
	levelPath,
	onClose,
}: {
	readonly level: WorkspaceId;
	readonly levelPath: readonly WorkspaceId[];
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const { sheet, open } = useDialog(onClose);
	const held = useWorkspace(level);
	const models = useNewSessionModels(level);
	const { defaults } = useNearestDefaults(level);
	const [name, setName] = useState(t("newSessionName"));
	// Left untouched, the model is left out: the server takes the nearest defaults' (what the picker shows).
	const [model, setModel] = useState<ModelChoice | undefined>(undefined);
	const making = useSheetMake(open);
	if (!open) return null;
	const maker = held.kind === "ready" ? withTicks(held.ref, "make") : undefined;
	const ready = maker !== undefined && name.trim() !== "" && !making.pending;
	const make = () => {
		if (!ready) return;
		making.run(async (ctx) => {
			const input = model === undefined ? {} : { model };
			const { workspace: session } = await maker.makeWorkspace({ kind: SessionWorkspace.name, name, input }, ctx);
			return targetPath([...levelPath, session], { kind: "workspace", workspace: session }, APP);
		});
	};
	return (
		<SheetFrame onClose={sheet.close} title={t("newSession")}>
			<form
				data-coding-new-session-sheet={level}
				onSubmit={(event) => {
					event.preventDefault();
					make();
				}}
			>
				<Stack gap="small">
					<FirstLogin workspace={level} />
					<Field.Root>
						<Field.Label>{t("name")}</Field.Label>
						<Input
							data-coding-session-name=""
							onChange={(event) => setName(event.currentTarget.value)}
							value={name}
						/>
					</Field.Root>
					<Fieldset.Root>
						<Fieldset.Legend>{t("model")}</Fieldset.Legend>
						<ModelPicker models={models} onChange={setModel} value={model ?? defaults?.model ?? null} />
					</Fieldset.Root>
					<Button data-coding-make-session="" disabled={!ready} type="submit">
						{t("make")}
					</Button>
					{making.error === undefined ? null : <Text role="alert">{making.error}</Text>}
				</Stack>
			</form>
		</SheetFrame>
	);
}
