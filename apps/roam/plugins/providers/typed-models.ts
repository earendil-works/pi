// The session's image and classifier models for other plugins' tools (`TypedModels`, `contract.worker.ts`), over the
// worker's models in use: listed through `SessionModels.typed`, fetched one by one for a call (`ModelsInUse.typed`).

import { type Context, PluginError } from "@earendil-works/pi-roam/v1";
import { isModelType, type ModelTypeMap } from "@earendil-works/pi-roam/v1/worker";
import type { ModelId, ProviderId, TypedModelType } from "./contract.ts";
import type { TypedModelAccess } from "./contract.worker.ts";
import type { ModelsInUse } from "./models-in-use.ts";
import { NOT_OFFERED } from "./own.ts";
import { providersPlugin } from "./plugin.ts";

/** `TypedModels`' value over `inUse` (see `TypedModelAccess`). */
export function typedModelAccess(inUse: ModelsInUse): TypedModelAccess {
	return {
		list: async (type, query, context) => {
			const typed = inUse.sessionModels()?.typed;
			if (typed === undefined)
				throw new PluginError(providersPlugin.id("loading"), "providers: the session's models are still loading");
			return typed(query === undefined ? { type } : { type, query }, context);
		},
		model: async <T extends TypedModelType>(
			provider: ProviderId,
			model: ModelId,
			type: T,
			context: Context,
		): Promise<ModelTypeMap[T]> => {
			const found = await inUse.typed(provider, model, context);
			if (!isModelType(found, type))
				throw new PluginError(
					NOT_OFFERED,
					`providers: ${model} of ${provider} is ${found.type ?? "chat"}, not ${type}`,
				);
			return found;
		},
	};
}
