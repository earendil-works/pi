// Traditional Chinese catalog for pi.preferences.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/preferences";

export const catalog = {
	namespace: "pi.preferences",
	locale: "zh-Hant",
	messages: {
		saveFailed: "無法儲存您的偏好設定。請再試一次。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
