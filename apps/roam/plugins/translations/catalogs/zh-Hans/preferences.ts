// Simplified Chinese catalog for pi.preferences.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/preferences";

export const catalog = {
	namespace: "pi.preferences",
	locale: "zh-Hans",
	messages: {
		saveFailed: "无法保存你的偏好设置。请重试。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
