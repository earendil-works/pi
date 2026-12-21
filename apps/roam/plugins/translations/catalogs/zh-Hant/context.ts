// Traditional Chinese catalog for pi.context.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/context";

export const catalog = {
	namespace: "pi.context",
	locale: "zh-Hant",
	messages: {
		kindTitle: "Context 工具",
		hiddenLine: "此處已停用：此處及下層的 Agent 不會取得 Context 工具。",
		tickRead: "查看哪些 Context 工具已開啟",
		tickUse: "使用已開啟的 Context 工具",
		tickEdit: "開啟或關閉 Context 工具並變更其設定值",
		toolsNote: "即使在壓縮或交接之後，Agent 仍可搜尋並讀取自身對話中較早的訊息。",
		toolSearch: "搜尋較早的訊息",
		toolRead: "讀取較早的訊息",
		toolHandoff: "交接至新的 Context",
		toolHandoffLine: "僅在使用者要求時。",
		searchLimit: "預設搜尋上限",
		searchLimitLine: "Agent 可以為每次搜尋指定不同的上限。",
		hits: (count: number) => `${formatNumber(count)} 個結果`,
		cardSearched: "已搜尋對話紀錄",
		cardSearching: "正在搜尋對話紀錄",
		cardRead: "已讀取對話紀錄",
		cardReading: "正在讀取對話紀錄",
		cardHandoff: "Context 交接",
		cardHandingOff: "正在交接 Context",
		cardHandoffTimes: (count: number, _place: "first" | "later") =>
			count === 1 ? "Context 交接" : `${formatNumber(count)} 次 Context 交接`,
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
