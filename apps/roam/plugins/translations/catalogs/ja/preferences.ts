// Japanese catalog for pi.preferences.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/preferences";

export const catalog = {
	namespace: "pi.preferences",
	locale: "ja",
	messages: {
		saveFailed: "環境設定を保存できませんでした。もう一度お試しください。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
