// French catalog for pi.git.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/git";

export const catalog = {
	namespace: "pi.git",
	locale: "fr",
	messages: {
		failed: (words: string) => `Échec de Git : ${words}`,
		badRevision:
			"Les révisions de cette plage ne sont plus dans le dépôt. Actualisez pour voir les révisions actuelles.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
