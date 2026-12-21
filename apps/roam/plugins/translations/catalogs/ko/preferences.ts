// Korean catalog for pi.preferences.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/preferences";

export const catalog = {
	namespace: "pi.preferences",
	locale: "ko",
	messages: {
		saveFailed: "환경설정을 저장하지 못했습니다. 다시 시도하세요.",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
