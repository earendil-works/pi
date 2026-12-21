// models.json, pi's file of model providers, as the base's config reader reads it for this plugin: the Pi's own
// (`<config>/models.json`, the server's folder, never the config family folder: providers and keys are the server's)
// and the administrator's (the device policy's places), in pi's format with comments. Each entry may hold a key, headers
// and addresses: only that an entry is set is ever shown. Its one reporter is the keeper (`models-keeper.ts`).

import { defineConfigFile } from "@earendil-works/pi-roam/v1/server";
import { ModelsFileRoot } from "./models-file-schema.ts";
import { providersPlugin } from "./plugin.ts";

/** The Pi's and the administrator's models.json (pi's format), kept by `ModelsKeeper`. */
export const ModelsFile = defineConfigFile({
	name: "models.json",
	// pi reads it with comments.
	format: "jsonc",
	// The administrator's sources take the same shape.
	schema: ModelsFileRoot,
	// Every entry may hold keys, headers and addresses: only that an entry is set is shown.
	display: { "/providers/*": "present" },
	// `pi-roam config check` waits for the keeper's report of each generation.
	reporters: [providersPlugin.id("keeper")],
});
