// Whether a session's model choice is offered among the model rows a page holds (`modelOffer`) and which model it names
// (`offeredModel`): the model picker's reads.

import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ModelInfo, ProviderRows } from "./contract.ts";

/** The model a choice names among the rows, with its provider's name as people know it (its row's `name`). */
export type OfferedModel = { readonly providerLabel: string; readonly model: ModelInfo };

/**
 * Whether the choice is offered: `"offered"` (the choice is offered, or nothing is chosen and some model is there to
 * choose), `"gone"` (the choice is no longer offered), `"none"` (nothing chosen, and no model offered at all).
 */
export type ModelOffer = "offered" | "gone" | "none";

/**
 * The model `choice` names among `models`, with its provider's name; `undefined`: not offered there, or they load still.
 */
export function offeredModel(
	models: readonly ProviderRows[] | undefined,
	choice: ModelChoice,
): OfferedModel | undefined {
	const row = models?.find(({ provider }) => provider === choice.provider);
	const model = row?.models.find((info) => info.model === choice.model);
	return row === undefined || model === undefined ? undefined : { providerLabel: row.name, model };
}

/** Whether `choice` is offered among `models` (see `ModelOffer`). */
export function modelOffer(models: readonly ProviderRows[], choice: ModelChoice | null): ModelOffer {
	if (choice === null) return models.some((row) => row.models.length !== 0) ? "offered" : "none";
	return offeredModel(models, choice) === undefined ? "gone" : "offered";
}
