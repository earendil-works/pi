// Traditional Chinese catalog for pi.agent-to-agent.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/agent-to-agent";
import { spaced } from "./spacing.ts";

export const catalog = {
	namespace: "pi.agent-to-agent",
	locale: "zh-Hant",
	messages: {
		kindTitle: "Agent 間通訊",
		tickRead: "查看哪些 Agent 間通訊工具已開啟",
		tickUse: "傳送訊息給其他工作階段的 Agent、讀取其回覆並停止其工作",
		tickEdit: "開啟或關閉 Agent 間通訊工具",
		toolsNote:
			"工作階段的 Agent 可以傳送訊息給其 Agent 網路中其他工作階段的 Agent、讀取其回覆並停止其工作。Agent 網路是指此設定生效的位置下層的工作階段。每個工作階段可以選擇哪些工作階段能傳送訊息給它。",
		hiddenLine: "此處已停用：此處及下層的 Agent 無法傳送訊息給其他工作階段，其他工作階段也無法傳送訊息給它們。",
		toolSend: "傳送訊息給其他工作階段",
		toolSendLine: "每則訊息都允許該工作階段回覆一次。",
		toolAnswer: "讀取其他工作階段的回覆",
		toolStop: "停止其他工作階段的工作",
		toolList: "列出可傳送訊息的工作階段",
		inbox: "來自其他工作階段的訊息",
		inboxOpen: "來自其 Agent 網路中的任何工作階段",
		inboxReplies: "僅限對其所傳訊息的回覆",
		inboxDefault: "預設值",
		inboxDefaultPrivate: "私人工作階段的預設值",
		shareSession: (place: string) =>
			`這裡的使用者可以使用此工作階段的 Agent，傳送訊息給${spaced(place)}的 Agent 網路中的其他工作階段、讀取其回覆並停止其工作。`,
		sharePlace: (place: string) =>
			`這裡的使用者可以使用這裡各工作階段的 Agent，傳送訊息給${spaced(place)}的 Agent 網路中的其他工作階段、讀取其回覆並停止其工作。`,
		cardSent: "已傳送訊息給其他工作階段",
		cardSending: "正在傳送訊息給其他工作階段",
		cardAnswers: "已讀取其他工作階段的回覆",
		cardReadingAnswers: "正在讀取其他工作階段的回覆",
		cardStopped: "已停止其他工作階段",
		cardStopping: "正在停止其他工作階段",
		cardListed: "已列出可傳送訊息的工作階段",
		cardListing: "正在列出可傳送訊息的工作階段",
		cardInboxRead: "已讀取工作階段的訊息接收設定",
		cardInboxReading: "正在讀取工作階段的訊息接收設定",
		cardInboxSet: "已變更工作階段的訊息接收設定",
		cardInboxSetting: "正在變更工作階段的訊息接收設定",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
