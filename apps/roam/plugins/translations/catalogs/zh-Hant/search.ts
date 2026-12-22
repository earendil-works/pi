// Traditional Chinese catalog for pi.search.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/search";

export const catalog = {
	namespace: "pi.search",
	locale: "zh-Hant",
	messages: {
		searchMessages: "搜尋訊息…",
		searchMessagesFor: (query: string) => `搜尋含有「${query}」的訊息`,
		messagePlaceholder: "輸入字詞或片語…",
		messageSearchIdle: "搜尋所有工作階段中的訊息",
		messageTooLong: (limit: number) => `最多輸入 ${limit} 個字元。`,
		searching: "搜尋中…",
		messageSearchEmpty: "沒有符合的訊息。",
		searchMatches: (count: number) => (count === 1 ? "1 個結果" : `顯示 ${formatNumber(count)} 個結果`),
		searchUnavailable: "目前無法使用訊息搜尋。",
		searchRetry: "重試",
		sessionName: "工作階段",
	} satisfies Partial<MessagesOf<typeof messages>>,
} satisfies Translation;
