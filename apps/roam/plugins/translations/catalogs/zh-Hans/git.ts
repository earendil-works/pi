// Simplified Chinese catalog for pi.git.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/git";

export const catalog = {
	namespace: "pi.git",
	locale: "zh-Hans",
	messages: {
		failed: (words: string) => `Git 执行失败：${words}`,
		badRevision: "此范围已不属于仓库当前的修订：请刷新。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
