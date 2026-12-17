// The git plugin's texts people read: the refusals of its commands.

import { gitPlugin } from "./plugin.ts";

/** The git plugin's texts, by key. */
export const messages = gitPlugin.messages({
	en: {
		failed: (words: string) => `Git failed: ${words}`,
		badRevision: "This range is not part of the repository's revisions now: refresh.",
	},
});
