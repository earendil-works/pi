// The base's own texts about keys (everything that reaches the page is a message): the hint a pending first step of a
// two-step key shows.

import { defineMessages } from "@earendil-works/chord";

/** The keys' messages, by key. */
export const keyMessages = defineMessages("pi.keys", {
	en: {
		waitingForKey: (keys: string) => `${keys} was pressed, waiting for the next key`,
	},
});
