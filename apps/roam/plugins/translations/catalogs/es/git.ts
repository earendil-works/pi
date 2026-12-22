// Spanish catalog for pi.git.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/git";

export const catalog = {
	namespace: "pi.git",
	locale: "es",
	messages: {
		failed: (words: string) => `Error de Git: ${words}`,
		badRevision: "Las revisiones de este rango ya no están en el repositorio. Actualiza para ver las actuales.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
