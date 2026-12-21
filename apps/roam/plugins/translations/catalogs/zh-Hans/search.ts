// Simplified Chinese catalog for pi.search.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/search";

export const catalog = {
	namespace: "pi.search",
	locale: "zh-Hans",
	messages: {
		searchMessages: "搜索消息…",
		searchMessagesFor: (query: string) => `搜索包含“${query}”的消息`,
		messagePlaceholder: "输入词语或短语…",
		messageSearchIdle: "在所有会话中搜索消息",
		messageTooLong: (limit: number) => `最多输入 ${formatNumber(limit)} 个字符。`,
		searching: "正在搜索…",
		messageSearchEmpty: "没有匹配的消息。",
		searchMatches: (count: number) => `显示 ${formatNumber(count)} 条结果`,
		searchUnavailable: "消息搜索不可用。",
		searchRetry: "重试",
		sessionName: "会话",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
