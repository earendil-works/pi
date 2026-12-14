// The identity plugin's texts people see: its title (its `pluginTitle`: the Plugins page). Prompts, tool descriptions
// and the docs stay English.

import { identityPlugin } from "./plugin.ts";

/** The identity plugin's texts, by key. */
export const messages = identityPlugin.messages({
	en: {
		plugin: "Pi Identity",
	},
});
