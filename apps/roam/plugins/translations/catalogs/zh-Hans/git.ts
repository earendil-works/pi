// Simplified Chinese catalog for pi.git.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/git";

export const catalog = {
	namespace: "pi.git",
	locale: "zh-Hans",
	messages: {
		failed: (words: string) => `Git 执行失败：${words}`,
		badRevision: "此范围中的修订已不在仓库中。请刷新以查看当前的修订。",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
