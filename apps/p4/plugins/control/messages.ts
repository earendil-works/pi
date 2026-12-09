// The control plugin's texts (decision 65): what a refused agent reads, and its tools' cards in a transcript.

import { controlPlugin } from "./plugin.ts";

/** The control plugin's texts, by key. */
export const messages = controlPlugin.messages({
	en: {
		noWork: "Applying and restarting need Work on This device for this session's agents.",
		cardApplying: "Applying plugin changes",
		cardApplied: "Applied plugin changes",
		cardApplyFailed: "Apply failed",
		cardApplies: (count: number) =>
			count === 1 ? "Applied plugin changes" : `Applied plugin changes ${count} times`,
		cardRestarting: "Restarting the server",
		cardRestarted: "Restarted the server",
		cardRestartFailed: "Restart refused",
		cardRestarts: (count: number) => (count === 1 ? "Restarted the server" : `Restarted the server ${count} times`),
	},
});
