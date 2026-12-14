// The project's make form (`ProjectMake`, ERNDL-1275; `MakeProps`), as rows: its folder (the Folder row, the folder
// picker `LocationPicker`: a machine the person may use, This device first, and a folder on it; required), the model
// its sessions start with (the model picker's rows, prefilled from the nearest defaults the person reads and sent as
// shown, never left to the server's nearest defaults, which may be ones the person can't read; the form waits until
// those are known, and holds Make with why when they failed), and Private (people from above never see it: one commit). A pick is kept as made, also when its
// machine's row goes from the live list: the make, checking the machine rule, refuses it, never a silent switch to this
// device. Until a folder is picked the frame's Make is held, saying so.

import type { Location, ModelChoice } from "@earendil-works/p4/v1/harness";
import {
	ErrorLine,
	type MakeProps,
	PrivateChoice,
	RowList,
	useMakeState,
	useMessages,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/p4/v1/web/providers";
import { LocationPicker, useNearestDefaults } from "@earendil-works/p4/v1/web/sessions";
import { useState } from "react";
import type { ProjectInput } from "./contract.ts";
import { messages } from "./messages.ts";

/** The make form (see the file's head). */
export function ProjectMake({ workspace, onState }: MakeProps<ProjectInput>) {
	const { t } = useMessages(messages);
	const held = useSessionModels(workspace, "new");
	const models = held.kind === "ready" ? held.rows : undefined;
	const nearest = useNearestDefaults(workspace);
	const defaults = nearest.kind === "ready" ? nearest.defaults : undefined;
	const [location, setLocation] = useState<Location | null>(null);
	// Untouched, it shows the nearest readable defaults' model, and that is what is sent.
	const [model, setModel] = useState<ModelChoice | null | undefined>(undefined);
	const shownModel = model === undefined ? (defaults?.model ?? null) : model;
	const [priv, setPrivate] = useState(false);
	useMakeState(
		onState,
		() =>
			nearest.kind === "loading"
				? { kind: "waiting" }
				: // The defaults failed: Make held with why, never a guess.
					nearest.kind === "failed"
					? { kind: "missing", line: nearest.error }
					: location === null
						? { kind: "missing", line: t("chooseFolder") }
						: {
								kind: "ready",
								input: {
									folder: location.folder,
									machine: location.machine,
									model: shownModel,
									...(priv ? { private: true } : {}),
								},
							},
		[nearest, location, shownModel, priv, t],
	);
	return (
		<div data-coding-project-make="">
			<RowList>
				<ValueRow
					control={
						<LocationPicker
							empty={messages.message("chooseFolderShort")}
							look="row"
							onChange={setLocation}
							value={location}
							workspace={workspace}
						/>
					}
					data={{ "data-coding-folder": "" }}
					label={t("folder")}
				/>
				<ModelPicker models={models} onChange={setModel} value={shownModel} variant="rows" />
				<PrivateChoice checked={priv} onChange={setPrivate} />
			</RowList>
			{held.kind === "failed" || held.kind === "unavailable" ? (
				<ErrorLine text={held.kind === "failed" ? held.error : held.why} />
			) : null}
		</div>
	);
}
