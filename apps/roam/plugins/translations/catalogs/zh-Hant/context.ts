// Traditional Chinese catalog for pi.context.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/context";

export const catalog = {
	namespace: "pi.context",
	locale: "zh-Hant",
	messages: {
		kindTitle: "上下文工具",
		hiddenLine: "此處已停用：此處及下層的代理不會取得上下文工具。",
		tickRead: "查看哪些上下文工具已開啟",
		tickUse: "使用已開啟的上下文工具",
		tickEdit: "開啟或關閉上下文工具並變更其設定值",
		toolsNote: "即使在壓縮或交接之後，代理仍可搜尋並讀取自身對話中較早的訊息。",
		toolSearch: "搜尋較早的訊息",
		toolRead: "讀取較早的訊息",
		toolHandoff: "交接至新的上下文",
		toolHandoffLine: "僅在使用者要求時。",
		searchLimit: "預設搜尋上限",
		searchLimitLine: "代理可以為每次搜尋指定不同的上限。",
		hits: (count: number) => `${formatNumber(count)} 個結果`,
		cardSearched: "已搜尋對話紀錄",
		cardSearching: "正在搜尋對話紀錄",
		cardRead: "已讀取對話紀錄",
		cardReading: "正在讀取對話紀錄",
		cardHandoff: "上下文交接",
		cardHandingOff: "正在交接上下文",
		cardHandoffTimes: (count: number, _place: "first" | "later") =>
			count === 1 ? "上下文交接" : `${formatNumber(count)} 次上下文交接`,
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
