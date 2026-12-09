// The Model and folder section's one line in the coding app's settings sheet (its `CodingSettings` summary): the model
// new sessions at the place start with, by its name ("Claude Sonnet 4.5"), from the nearest defaults the reader reads
// and the models offered there; the model's id while it isn't offered (or not known yet), "No model chosen" for none.

import type { WorkspaceId } from "@earendil-works/p4/v1";
import { useMessages, useNearestDefaults, useNewSessionModels } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

/** The model of the nearest defaults at `workspace`, by name. */
export function DefaultsSummary({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const { defaults } = useNearestDefaults(workspace);
	const models = useNewSessionModels(workspace);
	const model = defaults?.model;
	if (model === undefined) return null;
	if (model === null) return <>{t("noModel")}</>;
	const named = models
		?.find((row) => row.provider === model.provider)
		?.models.find((info) => info.model === model.model);
	return <>{named?.name ?? model.model}</>;
}
