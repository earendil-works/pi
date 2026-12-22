// Simplified Chinese catalog for pi.agent-to-agent.

import type { MessagesOf, Translation } from "@earendil-works/pi-roam/v1";
import type { messages } from "@earendil-works/pi-roam/v1/agent-to-agent";

export const catalog = {
	namespace: "pi.agent-to-agent",
	locale: "zh-Hans",
	messages: {
		kindTitle: "Agent 间通信",
		tickRead: "查看哪些 Agent 间通信工具已开启",
		tickUse: "向其他会话的 Agent 发送消息、读取其回答并停止其工作",
		tickEdit: "开启或关闭 Agent 间通信工具",
		toolsNote:
			"会话的 Agent 可以向其 Agent 网络中其他会话的 Agent 发送消息、读取其回答并停止其工作。Agent 网络是指此设置生效位置下级的会话。每个会话可以选择哪些会话能向其发送消息。",
		hiddenLine: "此处已停用：此处及下级的 Agent 无法向其他会话发送消息，其他会话也无法向它们发送消息。",
		toolSend: "向其他会话发送消息",
		toolSendLine: "每条消息允许对方会话回复一次。",
		toolAnswer: "读取其他会话的回答",
		toolStop: "停止其他会话的工作",
		toolList: "列出可发送消息的会话",
		inbox: "来自其他会话的消息",
		inboxOpen: "来自其 Agent 网络中的任意会话",
		inboxReplies: "仅限对其自身消息的回复",
		inboxDefault: "默认设置",
		inboxDefaultPrivate: "私有会话的默认设置",
		shareSession: (place: string) =>
			`此处的用户可以使用此会话的 Agent，向“${place}”的 Agent 网络中的其他会话发送消息、读取其回答并停止其工作。`,
		sharePlace: (place: string) =>
			`此处的用户可以使用此处各会话的 Agent，向“${place}”的 Agent 网络中的其他会话发送消息、读取其回答并停止其工作。`,
		cardSent: "已向另一个会话发送消息",
		cardSending: "正在向另一个会话发送消息",
		cardAnswers: "已读取另一个会话的回答",
		cardReadingAnswers: "正在读取另一个会话的回答",
		cardStopped: "已停止另一个会话",
		cardStopping: "正在停止另一个会话",
		cardListed: "已列出可发送消息的会话",
		cardListing: "正在列出可发送消息的会话",
		cardInboxRead: "已读取会话的消息接收范围",
		cardInboxReading: "正在读取会话的消息接收范围",
		cardInboxSet: "已设置会话的消息接收范围",
		cardInboxSetting: "正在设置会话的消息接收范围",
	} satisfies MessagesOf<typeof messages>,
} satisfies Translation;
