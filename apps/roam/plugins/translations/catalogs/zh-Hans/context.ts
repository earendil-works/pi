// Simplified Chinese catalog for pi.context.

import { formatNumber, type MessagesOf, type Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/context";

export const catalog = {
	namespace: "pi.context",
	locale: "zh-Hans",
	messages: {
		kindTitle: "上下文工具",
		hiddenLine: "此处已停用：此处及下级的 Agent 不会获得上下文工具。",
		tickRead: "查看哪些上下文工具已开启",
		tickUse: "使用已开启的上下文工具",
		tickEdit: "开启或关闭上下文工具并更改其值",
		toolsNote: "Agent 可以搜索和读取自身对话中更早的消息，即使在压缩或交接之后也可以。",
		toolSearch: "搜索更早的消息",
		toolRead: "读取更早的消息",
		toolHandoff: "交接到新的上下文",
		toolHandoffLine: "仅在用户要求时使用。",
		searchLimit: "默认搜索上限",
		searchLimitLine: "Agent 可以为每次搜索指定不同的上限。",
		hits: (count: number) => `${formatNumber(count)} 条结果`,
		cardSearched: "已搜索对话历史",
		cardSearching: "正在搜索对话历史",
		cardRead: "已读取对话历史",
		cardReading: "正在读取对话历史",
		cardHandoff: "上下文交接",
		cardHandingOff: "正在交接上下文",
		cardHandoffTimes: (count: number) => (count === 1 ? "上下文交接" : `${formatNumber(count)} 次上下文交接`),
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
