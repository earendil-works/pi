// Simplified Chinese catalog for pi.docs.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/docs";

export const catalog = {
	namespace: "pi.docs",
	locale: "zh-Hans",
	messages: {
		kindTitle: "Pi Roam 文档工具",
		toolsNote: "Agent 可以查阅 Pi Roam 及其插件的文档。",
		toolsHidden: "此处已停用：此处及下级的 Agent 不会获得文档工具。",
		toolList: "列出文档和摘要",
		toolRead: "阅读文档和章节",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
