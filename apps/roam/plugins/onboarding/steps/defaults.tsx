// Global's Session defaults as the reference's compact rows. The coding track's step: the model (with its thinking
// level) and the folder new sessions start in, each written at once (`setFields`). The provider step draws the model's
// rows alone (`DefaultsModelRows`) and its Next waits for a pick there (the shell's gate), so a model is chosen before
// the tour goes on.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { ErrorLine, RowList, useAction, useMessages, ValueRow } from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { LocationPicker } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ReactNode } from "react";
import { messages } from "../messages.ts";
import type { StepProps } from "../step-props.ts";
import { useProviders } from "../tour-facts.ts";
import { NotShown, useGlobalThing } from "./global-thing.tsx";

/** What the rows read of the Session defaults thing: its values. */
const DEFAULTS = ["defaults"] as const;

/** The Session defaults step's control (the coding track's): the model and the folder. */
export function DefaultsStep({ pi }: StepProps) {
	const { t } = useMessages(messages);
	const hold = useGlobalThing(pi, SessionDefaultsKind, DEFAULTS);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	const offered = useSessionModels(pi, "new");
	if (hold.kind !== "ready") return <NotShown hold={hold} />;
	const edit = hold.held.can.edit;
	const { model, location } = hold.held.data.defaults;
	// Live picks: one while the last is out goes too, the latest wins.
	const save =
		edit === undefined
			? undefined
			: (fields: Parameters<typeof edit.setFields>[0]) => void action.overlap((ctx) => edit.setFields(fields, ctx));
	return (
		<>
			<RowList data={{ "data-tour-rows": "defaults" }}>
				<ModelPicker
					models={offered.kind === "ready" ? offered.rows : undefined}
					onChange={save === undefined ? undefined : (chosen) => save({ model: chosen })}
					value={model}
					variant="rows"
				/>
				<ValueRow
					control={
						<LocationPicker
							look="row"
							onChange={save === undefined ? undefined : (chosen) => save({ location: chosen })}
							takes="choice"
							value={location}
							workspace={pi}
						/>
					}
					label={t("folder")}
				/>
			</RowList>
			<ModelsRefused offered={offered} />
			<ErrorLine text={action.error} />
		</>
	);
}

/** What the model's rows take: Pi's id, and what goes above them, given the chosen model's name (`undefined`: none). */
export type DefaultsModelRowsProps = {
	readonly pi: WorkspaceId;
	readonly lead: (model: string | undefined) => ReactNode;
};

/**
 * Global's Session defaults' model as rows (the model and its thinking level): the one chosen, offered by a connected
 * provider (a disconnected provider's names none), each pick saved at once. `lead` draws what goes above them.
 */
export function DefaultsModelRows({ pi, lead }: DefaultsModelRowsProps) {
	const hold = useGlobalThing(pi, SessionDefaultsKind, DEFAULTS);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	const offered = useSessionModels(pi, "new");
	const providers = useProviders(pi);
	if (hold.kind !== "ready") return <NotShown hold={hold} />;
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const edit = hold.held.can.edit;
	const chosen = hold.held.data.defaults.model;
	// A disconnected provider's model is no choice (as the tour's facts read it): the rows ask for one anew.
	const value = chosen !== null && providers?.includes(chosen.provider) === true ? chosen : null;
	return (
		<>
			{models === undefined ? null : lead(value === null ? undefined : modelName(models, value))}
			<RowList data={{ "data-tour-model": "" }}>
				<ModelPicker
					models={models}
					onChange={
						edit === undefined
							? undefined
							: // Live picks: one while the last is out goes too, the latest wins.
								(model) => void action.overlap((ctx) => edit.setFields({ model }, ctx))
					}
					value={value}
					variant="rows"
				/>
			</RowList>
			<ModelsRefused offered={offered} />
			<ErrorLine text={action.error} />
		</>
	);
}

/** The models' list's refusal or failure, in its words (nothing while it loads or once it is read). */
function ModelsRefused({ offered }: { readonly offered: ReturnType<typeof useSessionModels> }) {
	if (offered.kind === "failed") return <ErrorLine text={offered.error} />;
	if (offered.kind === "unavailable") return <ErrorLine text={offered.why} />;
	return null;
}

/** `choice`'s model by its name among `rows`, else its id; `undefined` while the rows load. */
export function modelName(rows: readonly ProviderRows[] | undefined, choice: ModelChoice): string | undefined {
	if (rows === undefined) return undefined;
	const info = rows
		.find((row) => row.provider === choice.provider)
		?.models.find((each) => each.model === choice.model);
	return info?.name ?? choice.model;
}
