// Traditional Chinese catalog for pi.git.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/git";

export const catalog = {
	namespace: "pi.git",
	locale: "zh-Hant",
	messages: {
		failed: (words: string) => `Git 執行失敗：${words}`,
		badRevision: "此範圍已不在存放庫目前的修訂版本中：請重新整理。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
