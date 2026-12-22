// The git plugin's texts people read: the refusals of its commands.

import { gitPlugin } from "./plugin.ts";

/** The git plugin's texts, by key. */
export const messages = gitPlugin.messages({
	en: {
		failed: (words: string) => `Git failed: ${words}`,
		badRevision: "The revisions in this range are no longer in the repository. Refresh to see the current ones.",
	},
});
